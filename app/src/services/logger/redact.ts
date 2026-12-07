const SENSITIVE_KEY_PATTERN =
  /^(password|passwd|pwd|token|tokenValue|accessToken|refreshToken|authorization|cookie|secret|apiKey|phone|mobile|idCard|plateNumber)$/i;

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }

  if (typeof value === 'object') {
    if (value instanceof Error) {
      return {
        name: value.name,
        message: value.message,
      };
    }

    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = redactSensitiveData(entry, depth + 1);
      }
    }
    return result;
  }

  return value;
}
