#!/usr/bin/env node
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crc32, inflateSync } = require('node:zlib');

const locations = {
  web: ['web.loginWide', 'web.loginNarrow', 'web.sidebar', 'web.sidebarCollapsed', 'web.drawer'],
  'outbound-web': ['outbound.header'],
  app: ['app.login'],
};
const fixedBackground = {
  'web.loginWide': 'dark',
  'outbound.header': 'light',
  'app.login': 'dark',
};
const variants = ['full', 'mark'];
const tones = ['light', 'dark'];
const generatedDir = 'src/generated/branding';
const publicDir = 'public/branding-generated';
const manifestName = generatedDir + '/manifest.json';

function fail(key, message) {
  throw new Error(key + '：' + message);
}

function object(value, keys, key) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(key, '必须为对象');
  for (const field of Object.keys(value)) {
    if (!keys.includes(field)) fail(key + '.' + field, '未知配置项');
  }
  for (const field of keys) {
    if (!Object.hasOwn(value, field)) fail(key + '.' + field, '缺少配置项');
  }
  return value;
}

function positive(value, key) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) fail(key, '必须为有限正数');
}

function color(value, key) {
  if (typeof value !== 'string' || !/^#[a-f\d]{6}$/i.test(value)) fail(key, '需要 #RRGGBB 色值');
}

function svgSize(bytes, key) {
  const svg = bytes.toString('utf8').trim().replace(/^<\?xml[^?]*\?>\s*/, '');
  const root = /^<svg\b([^>]*)>[\s\S]*<\/svg>$/.exec(svg);
  if (!root || !/\bxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/.test(root[1])) {
    fail(key, '需要独立的 SVG 文件');
  }
  // 发布素材必须能独立离线渲染。
  const references = svg.matchAll(/\bhref\s*=\s*["']([^"']*)["']|url\(\s*["']?([^)'"]*)["']?\s*\)/gi);
  if (/<(?:!DOCTYPE|!ENTITY|script\b|foreignObject\b)|\bon\w+\s*=|@import/i.test(svg)
      || [...references].some(match => !(match[1] ?? match[2]).trim().startsWith('#'))) {
    fail(key, 'SVG 只允许本地片段引用，禁止脚本和嵌入内容');
  }
  const tags = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/([\w:.-]+)\s*>|<([\w:.-]+)(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*\s*(\/?)>/y;
  const stack = [];
  let cursor = svg.indexOf('<');
  while (cursor >= 0) {
    tags.lastIndex = cursor;
    const tag = tags.exec(svg);
    if (!tag) fail(key, 'SVG 存在无效的 XML 标签');
    if (tag[1] && stack.pop() !== tag[1]) fail(key, 'SVG 标签未按顺序闭合：' + tag[1]);
    if (tag[2] && !tag[3]) stack.push(tag[2]);
    cursor = svg.indexOf('<', tags.lastIndex);
  }
  if (stack.length) fail(key, 'SVG 存在未闭合标签');
  const box = /\bviewBox\s*=\s*["']([^"']+)["']/.exec(root[1])?.[1]
    .trim().split(/[\s,]+/).map(Number);
  if (box?.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) {
    fail(key, 'SVG viewBox 宽高必须为有限正数');
  }
  return [box[2], box[3]];
}

function paeth(left, up, diagonal) {
  const estimate = left + up - diagonal;
  const leftDiff = Math.abs(estimate - left);
  const upDiff = Math.abs(estimate - up);
  const diagonalDiff = Math.abs(estimate - diagonal);
  if (leftDiff <= upDiff && leftDiff <= diagonalDiff) return left;
  return upDiff <= diagonalDiff ? up : diagonal;
}

function validateAlpha(pixels, width, height, key) {
  let previous = Buffer.alloc(width);
  let current = Buffer.alloc(width);
  let hasTransparency = false;
  let hasContent = false;
  let offset = 0;
  for (let y = 0; y < height; y++) {
    const filter = pixels[offset++];
    for (let x = 0; x < width; x++) {
      const left = current[x - 1] ?? 0;
      const up = previous[x];
      const diagonal = previous[x - 1] ?? 0;
      let prediction = 0;
      if (filter === 1) prediction = left;
      if (filter === 2) prediction = up;
      if (filter === 3) prediction = Math.floor((left + up) / 2);
      if (filter === 4) prediction = paeth(left, up, diagonal);
      const alpha = (pixels[offset + 3] + prediction) & 255;
      current[x] = alpha;
      hasTransparency ||= alpha < 255;
      hasContent ||= alpha > 0;
      offset += 4;
    }
    [previous, current] = [current, previous];
  }
  if (!hasContent || !hasTransparency) fail(key, 'RGBA 图像须包含可见内容与透明区域');
}

function pngSize(bytes, key, opacity) {
  if (bytes.length < 45 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
      || bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    fail(key, '需要有效的 PNG 文件');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const type = bytes[25];
  if (!width || !height || width > 4096 || height > 4096) fail(key, 'PNG 宽高须为 1–4096 px');
  if (bytes[24] !== 8 || ![2, 6].includes(type) || bytes[26] || bytes[27] || bytes[28]) {
    fail(key, 'PNG 必须为非隔行的 8 位 RGB 或 RGBA');
  }
  if (opacity === 'opaque' && type !== 2) fail(key, '需要无 Alpha 通道的 iOS RGB 图标');
  if (opacity === 'transparent' && type !== 6) fail(key, '需要带透明通道的 RGBA 图像');

  const compressed = [];
  let offset = 8;
  let ended = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const chunk = bytes.toString('ascii', offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (end > bytes.length) fail(key, 'PNG 数据块不完整');
    if (crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) {
      fail(key, 'PNG 数据块校验失败：' + chunk);
    }
    if (chunk === 'tRNS') fail(key, 'PNG 透明区域请使用 RGBA');
    if (chunk === 'IDAT') compressed.push(bytes.subarray(offset + 8, end - 4));
    if (chunk === 'IEND') {
      ended = length === 0 && end === bytes.length;
      break;
    }
    offset = end;
  }
  if (!ended || !compressed.length) {
    fail(key, 'PNG 缺少图像数据或结束标记');
  }
  const stride = width * (type === 6 ? 4 : 3) + 1;
  let pixels;
  try {
    pixels = inflateSync(Buffer.concat(compressed), { maxOutputLength: stride * height });
  } catch {
    fail(key, 'PNG 图像数据无法解码');
  }
  if (pixels.length !== stride * height) fail(key, 'PNG 图像数据与尺寸不符');
  for (let row = 0; row < pixels.length; row += stride) {
    if (pixels[row] > 4) fail(key, 'PNG 图像数据使用未知滤波方式');
  }
  if (opacity === 'transparent') validateAlpha(pixels, width, height, key);
  return [width, height];
}

function loadBrand(source) {
  let input;
  try {
    input = JSON.parse(fs.readFileSync(path.join(source, 'brand.json'), 'utf8'));
  } catch (error) {
    fail('brand.json', error.message);
  }
  const config = object(input, ['brandName', 'shortName', 'primaryColor', 'assets', 'display'], 'brand.json');
  for (const key of ['brandName', 'shortName']) {
    if (typeof config[key] !== 'string' || !config[key].trim() || config[key] !== config[key].trim()) {
      fail(key, '需要非空名称，且首尾不能带空格');
    }
  }
  color(config.primaryColor, 'primaryColor');
  object(config.display, Object.values(locations).flat(), 'display');
  for (const [location, options] of Object.entries(config.display)) {
    const key = 'display.' + location;
    object(options, ['variant', 'size', 'tone'], key);
    if (!variants.includes(options.variant)) fail(key + '.variant', '仅支持 full 或 mark');
    if (!['auto', 'original', 'white'].includes(options.tone)) fail(key + '.tone', '仅支持 auto、original 或 white');
    positive(options.size, key + '.size');
  }

  function asset(file, key, directory, allowed, opacity) {
    const label = key + ' (' + file + ')';
    if (typeof file !== 'string' || /[\\:\x00-\x1f]/.test(file)
        || !file.startsWith(directory + '/') || path.posix.normalize(file) !== file) {
      fail(label, '必须引用 branding/' + directory + '/ 下的相对文件路径');
    }
    const ext = path.extname(file);
    if (!allowed.includes(ext)) fail(label, '允许的格式：' + allowed.join('、'));
    const absolute = path.join(source, file);
    let data;
    try {
      const resolved = fs.realpathSync(absolute);
      // 也拒绝指向 originals 或源目录外的符号链接。
      if (resolved !== absolute) fail(label, '不能通过符号链接引用素材');
      if (!fs.statSync(resolved).isFile()) fail(label, '必须为文件');
      data = fs.readFileSync(resolved);
    } catch (error) {
      if (error.code === 'ENOENT') fail(label, '素材文件不存在');
      throw error;
    }
    const [width, height] = ext === '.svg' ? svgSize(data, label) : pngSize(data, label, opacity);
    return { data, ext, width, height };
  }

  const assets = object(config.assets, ['full', 'mark', 'app', 'favicon', 'native'], 'assets');
  const web = {};
  const app = {};
  object(assets.app, variants, 'assets.app');
  for (const variant of variants) {
    const webKey = 'assets.' + variant;
    const appKey = 'assets.app.' + variant;
    const webTones = object(assets[variant], tones, webKey);
    const appTones = object(assets.app[variant], tones, appKey);
    web[variant] = {};
    app[variant] = {};
    for (const tone of tones) {
      const key = appKey + '.' + tone;
      const files = appTones[tone];
      web[variant][tone] = webTones[tone] === null ? null
        : asset(webTones[tone], webKey + '.' + tone, 'logos', ['.svg', '.png']);
      if (files === null) {
        app[variant][tone] = null;
        continue;
      }
      // 定稿登录标志按原始分辨率打包，由 BrandLogo 等比缩放。
      if (variant === 'full' && tone === 'dark' && files === 'originals/app-navy-gold.png') {
        app[variant][tone] = [asset(files, key, 'originals', ['.png'], 'opaque')];
        continue;
      }
      const scales = ['1x', '2x', '3x'];
      object(files, scales, key);
      const images = scales.map(scale => asset(files[scale], key + '.' + scale, 'logos', ['.png'], 'transparent'));
      const [base] = images;
      for (const [index, image] of images.entries()) {
        if (image.width !== base.width * (index + 1) || image.height !== base.height * (index + 1)) {
          fail(key + '.' + scales[index] + ' (' + files[scales[index]] + ')', '宽高必须是 1x 图片的对应倍率');
        }
      }
      app[variant][tone] = images;
    }
  }

  const favicon = object(assets.favicon, ['mark', 'webFallback', 'outboundFallback'], 'assets.favicon');
  const favicons = Object.fromEntries(Object.entries(favicon).map(([key, file]) => {
    const label = 'assets.favicon.' + key;
    if (key === 'mark' && file === null) return [key, null];
    const image = asset(file, label, 'icons', ['.svg', '.png']);
    if (image.width !== image.height || image.width < 16) fail(label + ' (' + file + ')', '需要至少 16×16 的正方形 favicon');
    return [key, image];
  }));

  const native = object(assets.native, [
    'iosIcon', 'androidForeground', 'androidBackgroundColor',
    'splashImage', 'splashBackgroundColor', 'splashImageWidth',
  ], 'assets.native');
  const nativeFiles = {};
  for (const [key, directory, opacity] of [
    ['iosIcon', 'icons', 'opaque'],
    ['androidForeground', 'icons', 'transparent'],
    ['splashImage', 'splash', undefined],
  ]) {
    const label = 'assets.native.' + key;
    const image = asset(native[key], label, directory, ['.png'], opacity);
    if (image.width !== 1024 || image.height !== 1024) {
      fail(label + ' (' + native[key] + ')', '需要 1024×1024 的原生画布');
    }
    nativeFiles[key] = image;
  }
  color(native.androidBackgroundColor, 'assets.native.androidBackgroundColor');
  color(native.splashBackgroundColor, 'assets.native.splashBackgroundColor');
  positive(native.splashImageWidth, 'assets.native.splashImageWidth');
  if (!Number.isInteger(native.splashImageWidth) || native.splashImageWidth > 288) {
    fail('assets.native.splashImageWidth', '必须为不超过 Android 启动画布 288dp 的整数');
  }
  return { config, web, app, favicons, nativeFiles };
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';

function render(target, source, input) {
  const { config, web, app, favicons, nativeFiles } = input;
  const files = new Map();
  const display = Object.fromEntries(locations[target].map(key => [key, config.display[key]]));
  const brand = { brandName: config.brandName, shortName: config.shortName, primaryColor: config.primaryColor,
    initial: [...config.shortName][0], display };
  const appTarget = target === 'app';
  const siteAsset = (image, prefix) => {
    const file = 'branding-generated/' + prefix + '.' + hash(image.data).slice(0, 16) + image.ext;
    files.set('public/' + file, image.data);
    return file;
  };
  const used = Object.entries(display);
  const images = Object.fromEntries(variants.map(variant => [
    variant, Object.fromEntries(tones.map(tone => {
      const selected = used.some(([location, options]) => {
        if (options.variant !== variant) return false;
        if (options.tone === 'auto') return !fixedBackground[location] || fixedBackground[location] === tone;
        return (options.tone === 'white' ? 'dark' : 'light') === tone;
      });
      const image = selected ? (appTarget ? app : web)[variant][tone] : null;
      if (image && appTarget) {
        const stem = './' + variant + '-' + tone;
        image.forEach((scale, i) => {
          const file = stem + (i ? '@' + (i + 1) + 'x' : '') + '.png';
          files.set(generatedDir + '/' + file.slice(2), scale.data);
        });
        return [tone, stem + '.png'];
      }
      return [tone, image ? siteAsset(image, variant + '-' + tone) : null];
    })),
  ]));

  const assetsCode = appTarget
    ? '{\n' + variants.map(variant => '  ' + variant + ': {\n' + tones.map(tone => {
      const file = images[variant][tone];
      // Metro requires a literal require for each image family.
      return '    ' + tone + ': ' + (file ? 'require(' + JSON.stringify(file) + ') as number' : 'null') + ',';
    }).join('\n') + '\n  },').join('\n') + '\n}'
    : JSON.stringify(images, null, 2);
  const placement = locations[target].map(key => JSON.stringify(key)).join(' | ');
  const brandCode = [
    "type PlacementOptions = { variant: 'full' | 'mark'; size: number; tone: 'auto' | 'original' | 'white' };",
    'type Placement = ' + placement + ';',
    'type Brand = { brandName: string; shortName: string; primaryColor: string; initial: string; display: Record<Placement, PlacementOptions> };',
    '',
    'export const brand: Brand = ' + JSON.stringify(brand, null, 2) + ';',
    '',
    "export const logoAssets: Record<PlacementOptions['variant'], Record<'light' | 'dark', "
      + (appTarget ? 'number' : 'string') + ' | null>> = ' + assetsCode + ';',
  ].join('\n');
  files.set(generatedDir + '/brand.ts', brandCode + '\n');

  let favicon;
  if (appTarget) {
    const native = config.assets.native;
    function nativeAsset(key) {
      const file = generatedDir + '/' + key + '.png';
      files.set(file, nativeFiles[key].data);
      return './' + file;
    }
    files.set(generatedDir + '/native.json', json({
      name: config.shortName,
      iosIcon: nativeAsset('iosIcon'),
      androidForeground: nativeAsset('androidForeground'),
      androidBackgroundColor: native.androidBackgroundColor,
      splashImage: nativeAsset('splashImage'),
      splashBackgroundColor: native.splashBackgroundColor,
      splashImageWidth: native.splashImageWidth,
    }));
  } else {
    const image = favicons.mark ?? favicons[target === 'web' ? 'webFallback' : 'outboundFallback'];
    favicon = { file: siteAsset(image, 'favicon'), type: image.ext === '.svg' ? 'image/svg+xml' : 'image/png' };
    files.set(generatedDir + '/BrandLogo.tsx', fs.readFileSync(path.join(source, 'BrandLogo.tsx')));
  }

  const manifest = { ...(favicon && { favicon }), files: [...files.keys()].sort() };
  files.set(manifestName, json(manifest));
  return { files, manifest };
}

function readIfPresent(file) {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

function publish(project, output) {
  const previous = readIfPresent(path.join(project, manifestName));
  const priorFiles = previous ? JSON.parse(previous).files : [];
  for (const [relative, data] of output.files) {
    const file = path.join(project, relative);
    const bytes = Buffer.from(data);
    if (readIfPresent(file)?.equals(bytes)) continue;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      fs.writeFileSync(temporary, bytes, { flag: 'wx' });
      fs.renameSync(temporary, file);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }
  for (const relative of priorFiles) {
    if (output.files.has(relative)) continue;
    // The manifest can only identify direct children in the two owned directories.
    const dir = path.posix.dirname(relative);
    if (relative.includes('\\') || ![generatedDir, publicDir].includes(dir)) {
      fail(manifestName, '无效生成路径 ' + relative);
    }
    fs.rmSync(path.join(project, relative), { force: true });
  }
}

function sync(targets = Object.keys(locations), { check = false, source = __dirname } = {}) {
  for (const target of targets) {
    if (!Object.hasOwn(locations, target)) fail('target', '未知目标 ' + target);
  }
  const root = path.dirname(__dirname);
  const input = loadBrand(fs.realpathSync(source));
  const outputs = targets.map(target => [target, render(target, source, input)]);
  if (!check) {
    for (const [target, output] of outputs) publish(path.join(root, target), output);
    return outputs[0]?.[1].manifest;
  }

  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'fenchichun-brand-'));
  try {
    for (const [target, output] of outputs) {
      const project = path.join(temporary, target);
      publish(project, output);
      const repeated = render(target, source, input);
      publish(project, repeated);
      for (const [relative, expected] of output.files) {
        if (!fs.readFileSync(path.join(project, relative)).equals(Buffer.from(expected))) {
          fail(target + '/' + relative, '同步内容不一致');
        }
      }
    }
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

function viteBranding(target) {
  const { favicon } = sync([target]);
  let base;
  return {
    name: 'fenchichun-branding',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler() {
        return [{
          tag: 'link',
          attrs: { rel: 'icon', type: favicon.type, href: base + favicon.file },
          injectTo: 'head',
        }];
      },
    },
  };
}

module.exports = { sync, viteBranding };

if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    const targets = args.filter(arg => arg !== '--check');
    const check = args.includes('--check');
    sync(targets.length ? targets : undefined, { check });
    console.log(check ? '品牌配置、素材和临时生成结果检查通过' : '品牌资源已同步：' + (targets.join('、') || '三端'));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
