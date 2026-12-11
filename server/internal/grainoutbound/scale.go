package grainoutbound

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// ScaleClient reads the local site's public device endpoint. The latest
// standalone-site server exposes /api/weighing/scales/{code}/device without a
// token; older deployments still require Bearer auth, so a configured service
// account is used only as a fallback on 401.
type ScaleClient struct {
	baseURL      string
	username     string
	password     string
	defaultScale string
	staleAfter   time.Duration
	http         *http.Client
	mu           sync.Mutex
	token        string
	expiresAt    time.Time
}

func NewScaleClient() *ScaleClient {
	client := &ScaleClient{
		baseURL:      strings.TrimRight(strings.TrimSpace(os.Getenv("WEIGHBRIDGE_API_URL")), "/"),
		username:     strings.TrimSpace(os.Getenv("WEIGHBRIDGE_USERNAME")),
		password:     os.Getenv("WEIGHBRIDGE_PASSWORD"),
		defaultScale: strings.TrimSpace(os.Getenv("WEIGHBRIDGE_SCALE_CODE")),
		staleAfter:   scaleStaleAfterFromEnv(),
		http:         &http.Client{Timeout: 4 * time.Second},
	}
	if client.baseURL == "" && strings.EqualFold(os.Getenv("APP_ENV"), "dev") {
		// 开发环境读取本厂过磅服务里的 mock Agent，与真实地磅走同一条设备接口。
		client.baseURL = "http://127.0.0.1:8900/api"
	}
	if client.defaultScale == "" {
		client.defaultScale = "WB01"
	}
	return client
}

// scaleStaleAfterFromEnv allows deployments with modest clock skew between the
// cloud host and the factory host to accept a device reading for longer than the
// default five seconds. Production keeps five seconds unless explicitly set.
func scaleStaleAfterFromEnv() time.Duration {
	value := strings.TrimSpace(os.Getenv("WEIGHBRIDGE_STALE_AFTER"))
	if value == "" {
		return 5 * time.Second
	}
	seconds, err := strconv.Atoi(value)
	if err != nil || seconds < 1 || seconds > 300 {
		return 5 * time.Second
	}
	return time.Duration(seconds) * time.Second
}

// Read reads the latest weight. stage is kept for callers that distinguish the
// first and second weighing; the device endpoint reports one current value.
func (c *ScaleClient) Read(ctx context.Context, scaleCode, stage string) (ScaleReading, error) {
	_ = stage
	if scaleCode == "" {
		scaleCode = c.defaultScale
	}
	if c.baseURL == "" {
		return ScaleReading{Message: "地磅接口未配置"}, nil
	}
	if scaleCode == "" {
		return ScaleReading{Message: "未配置地磅号"}, nil
	}
	body, err := c.get(ctx, "/weighing/scales/"+url.PathEscape(scaleCode)+"/device")
	if err != nil {
		return ScaleReading{Message: "地磅服务不可用"}, err
	}
	data, err := parseDevicePayload(body)
	if err != nil {
		return ScaleReading{Message: "地磅响应格式错误"}, err
	}
	reading := ScaleReading{
		Online: data.Online, Stable: data.Stable, DeviceOK: data.DeviceOK,
		ReceivedAt: data.ReceivedAt,
	}
	if data.Weight != nil {
		if weight, parseErr := parseTonneString(*data.Weight); parseErr == nil {
			reading.WeightMilliTonne = weight
		} else {
			reading.Message = "称重读数无效"
		}
	}
	switch {
	case !reading.Online:
		reading.Message = "地磅离线"
	case !reading.DeviceOK:
		reading.Message = "地磅仪表故障"
	case data.Weight == nil:
		reading.Message = "重量不可用，请等待仪表上报"
	case !reading.Stable:
		reading.Message = "读数不稳定，请等待稳定"
	case data.ReceivedAt != nil && time.Since(*data.ReceivedAt) > c.staleAfter:
		reading.Message = "称重读数已超时"
	case reading.Message == "":
		reading.Available = true
		reading.Message = "读数可用"
	}
	if data.Error != "" && !reading.Available {
		reading.Message = data.Error
	}
	return reading, nil
}

// PlateCandidates reads the local site's anonymous plate-recognition candidates
// for the configured physical scale. Failures degrade gracefully to Available=false
// so mobile recent plates and manual input remain usable.
func (c *ScaleClient) PlateCandidates(ctx context.Context, scaleCode string) PlateCandidatesResponse {
	if scaleCode == "" {
		scaleCode = c.defaultScale
	}
	res := PlateCandidatesResponse{
		Items:        []PlateCandidate{},
		RecentPlates: []string{},
	}
	if c.baseURL == "" {
		res.Message = "地磅接口未配置"
		return res
	}
	if scaleCode == "" {
		res.Message = "未配置地磅号"
		return res
	}
	body, err := c.get(ctx, "/weighing/plate-candidates?scale="+url.QueryEscape(scaleCode))
	if err != nil {
		res.Message = "地磅车牌识别暂不可用"
		return res
	}
	data, err := parsePlateCandidatesPayload(body)
	if err != nil {
		res.Message = "地磅车牌识别响应格式错误"
		return res
	}
	refTime := time.Now()
	if data.ServerTime != nil && !data.ServerTime.IsZero() {
		refTime = *data.ServerTime
	}
	seen := make(map[string]struct{}, len(data.Items))
	items := make([]PlateCandidate, 0, len(data.Items))
	for _, item := range data.Items {
		plate := NormalizePlate(item.Plate)
		if plate == "" {
			continue
		}
		if item.ExpiresAt != nil && !item.ExpiresAt.After(refTime) {
			continue
		}
		if _, exists := seen[plate]; exists {
			continue
		}
		seen[plate] = struct{}{}
		item.Plate = plate
		items = append(items, item)
	}
	res.Available = true
	res.Message = "识别候选可用"
	res.ServerTime = data.ServerTime
	res.Items = items
	return res
}

type plateCandidatesPayload struct {
	Items      []PlateCandidate `json:"items"`
	NextCursor string           `json:"nextCursor"`
	ServerTime *time.Time       `json:"serverTime"`
}

func parsePlateCandidatesPayload(body []byte) (plateCandidatesPayload, error) {
	var envelope struct {
		Code    int             `json:"code"`
		Message string          `json:"message"`
		Data    json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		return plateCandidatesPayload{}, err
	}
	if envelope.Code != 0 && envelope.Code != http.StatusOK {
		return plateCandidatesPayload{}, fmt.Errorf("weighbridge code %d: %s", envelope.Code, envelope.Message)
	}
	payload := body
	if len(envelope.Data) > 0 && string(envelope.Data) != "null" {
		payload = envelope.Data
	}
	var data plateCandidatesPayload
	if err := json.Unmarshal(payload, &data); err != nil {
		return plateCandidatesPayload{}, err
	}
	return data, nil
}

type devicePayload struct {
	Online     bool       `json:"online"`
	DeviceOK   bool       `json:"deviceOk"`
	Stable     bool       `json:"stable"`
	Weight     *string    `json:"weight"`
	Unit       string     `json:"unit"`
	ReceivedAt *time.Time `json:"receivedAt"`
	Error      string     `json:"error"`
}

// parseDevicePayload accepts both the public raw payload and the historical
// {code,message,data} envelope used by the authenticated endpoint.
func parseDevicePayload(body []byte) (devicePayload, error) {
	var envelope struct {
		Code    int             `json:"code"`
		Message string          `json:"message"`
		Data    json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		return devicePayload{}, err
	}
	payload := body
	if len(envelope.Data) > 0 && string(envelope.Data) != "null" {
		payload = envelope.Data
	}
	var data devicePayload
	if err := json.Unmarshal(payload, &data); err != nil {
		return devicePayload{}, err
	}
	return data, nil
}

func (c *ScaleClient) get(ctx context.Context, path string) ([]byte, error) {
	body, status, err := c.request(ctx, path, "")
	if err != nil {
		return nil, err
	}
	if status == http.StatusOK {
		return body, nil
	}
	if status != http.StatusUnauthorized {
		return nil, fmt.Errorf("weighbridge http %d", status)
	}
	// Older local sites still require a Bearer token for the device endpoint.
	token, loginErr := c.login(ctx, false)
	if loginErr != nil {
		return nil, loginErr
	}
	body, status, err = c.request(ctx, path, token)
	if err != nil {
		return nil, err
	}
	if status != http.StatusOK {
		return nil, fmt.Errorf("weighbridge http %d", status)
	}
	return body, nil
}

func (c *ScaleClient) request(ctx context.Context, path, token string) ([]byte, int, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, c.baseURL+path, nil)
	if err != nil {
		return nil, 0, err
	}
	if token != "" {
		request.Header.Set("Authorization", token)
	}
	response, err := c.http.Do(request)
	if err != nil {
		return nil, 0, err
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		return nil, response.StatusCode, err
	}
	return body, response.StatusCode, nil
}

func (c *ScaleClient) login(ctx context.Context, force bool) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !force && c.token != "" && time.Now().Before(c.expiresAt) {
		return c.token, nil
	}
	payload, _ := json.Marshal(map[string]string{"username": c.username, "password": c.password})
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+"/auth/login", strings.NewReader(string(payload)))
	if err != nil {
		return "", err
	}
	request.Header.Set("Content-Type", "application/json")
	response, err := c.http.Do(request)
	if err != nil {
		return "", err
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		return "", err
	}
	var envelope struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Data    struct {
			TokenValue string `json:"tokenValue"`
			ExpiresIn  int64  `json:"expiresIn"`
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &envelope); err != nil {
		return "", err
	}
	if envelope.Code != 200 || envelope.Data.TokenValue == "" {
		return "", fmt.Errorf("地磅服务登录失败：%s", envelope.Message)
	}
	c.token = envelope.Data.TokenValue
	ttl := time.Duration(envelope.Data.ExpiresIn) * time.Second
	if ttl <= 0 {
		ttl = 30 * time.Minute
	}
	c.expiresAt = time.Now().Add(ttl - time.Minute)
	return c.token, nil
}

// parseTonneString converts the local site's tonne decimal string (up to three
// decimals) into milli-tonne without floating point rounding.
func parseTonneString(value string) (int64, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0, fmt.Errorf("empty weight")
	}
	negative := strings.HasPrefix(value, "-")
	if negative {
		value = value[1:]
	}
	parts := strings.Split(value, ".")
	if len(parts) > 2 || parts[0] == "" {
		return 0, fmt.Errorf("invalid weight")
	}
	whole, err := strconv.ParseInt(parts[0], 10, 64)
	if err != nil {
		return 0, err
	}
	fraction := ""
	if len(parts) == 2 {
		fraction = parts[1]
	}
	if len(fraction) > 3 {
		return 0, fmt.Errorf("invalid weight precision")
	}
	for len(fraction) < 3 {
		fraction += "0"
	}
	milli, err := strconv.ParseInt(fraction, 10, 64)
	if err != nil {
		return 0, err
	}
	result := whole*1000 + milli
	if negative {
		result = -result
	}
	return result, nil
}
