// Nhật ký dạng JSON mỗi dòng một sự kiện, dễ đọc bằng mắt và dễ đưa vào công cụ phân tích.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

export function createLogger({ level = 'info', write = (line) => process.stdout.write(`${line}\n`) } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info;
  const emit = (name) => (event, fields = {}) => {
    if (LEVELS[name] < threshold) return;
    const extra = fields instanceof Error ? { error: fields.message, stack: fields.stack?.split('\n').slice(0, 6).join(' | ') } : fields;
    write(JSON.stringify({ t: new Date().toISOString(), level: name, event, ...extra }));
  };
  return { debug: emit('debug'), info: emit('info'), warn: emit('warn'), error: emit('error') };
}

export const silentLogger = createLogger({ level: 'silent' });
