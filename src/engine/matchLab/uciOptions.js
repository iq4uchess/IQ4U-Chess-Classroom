const OPTION_TYPES = new Set(["spin", "check", "combo", "string", "button"]);

export function parseUciOptionLine(line) {
  if (typeof line !== "string" || !line.startsWith("option name ")) return null;
  const typeAt = line.indexOf(" type ", 12);
  if (typeAt < 0) return null;
  const name = line.slice(12, typeAt).trim();
  const tail = line.slice(typeAt + 6);
  const type = tail.split(/\s+/, 1)[0];
  if (!name || !OPTION_TYPES.has(type)) return null;
  const detail = tail.slice(type.length).trim();
  const option = { name, type, defaultValue: "", min: null, max: null, vars: [] };

  if (type === "spin") {
    const defaultMatch = detail.match(/(?:^|\s)default\s+(-?\d+(?:\.\d+)?)/i);
    const minMatch = detail.match(/(?:^|\s)min\s+(-?\d+(?:\.\d+)?)/i);
    const maxMatch = detail.match(/(?:^|\s)max\s+(-?\d+(?:\.\d+)?)/i);
    if (!defaultMatch || !minMatch || !maxMatch) return null;
    option.defaultValue = Number(defaultMatch[1]);
    option.min = Number(minMatch[1]);
    option.max = Number(maxMatch[1]);
    return option;
  }

  if (type === "check") {
    const match = detail.match(/(?:^|\s)default\s+(true|false)/i);
    option.defaultValue = match ? match[1].toLowerCase() === "true" : false;
    return option;
  }

  if (type === "combo") {
    const firstVar = detail.indexOf(" var ");
    const defaultPart = firstVar < 0 ? detail : detail.slice(0, firstVar);
    option.defaultValue = defaultPart.match(/(?:^|\s)default\s+(.*)$/i)?.[1]?.trim() || "";
    option.vars = [...detail.matchAll(/\svar\s+(.*?)(?=\svar\s|$)/g)].map((match) => match[1].trim()).filter(Boolean);
    return option.vars.length ? option : null;
  }

  const defaultAt = detail.search(/(?:^|\s)default\s/i);
  option.defaultValue = defaultAt < 0 ? "" : detail.slice(defaultAt).replace(/^\s*default\s*/i, "").trim();
  return option;
}

export function parseUciOptions(lines) {
  const options = new Map();
  for (const line of lines || []) {
    const option = parseUciOptionLine(line);
    if (option) options.set(option.name, option);
  }
  return options;
}

export function sanitizeUciOptionValue(option, value) {
  if (!option || option.type === "button") return undefined;
  if (option.type === "check") return Boolean(value);
  if (option.type === "spin") {
    const number = Number(value);
    const fallback = Number(option.defaultValue);
    const safe = Number.isFinite(number) ? number : fallback;
    const minimum = option.name === "Hash" ? Math.max(16, Number(option.min)) : Number(option.min);
    const maximum = option.name === "Hash" ? Math.min(1024, Number(option.max)) : Number(option.max);
    return Math.min(maximum, Math.max(minimum, Math.round(safe)));
  }
  if (option.type === "combo") return option.vars.includes(String(value)) ? String(value) : option.defaultValue;
  return String(value ?? option.defaultValue ?? "");
}

export function getUciSetOptionCommand(option, value) {
  if (!option?.name) return null;
  if (option.type === "button") return `setoption name ${option.name}`;
  const safe = sanitizeUciOptionValue(option, value);
  return `setoption name ${option.name} value ${safe}`;
}

export function getDynamicUciOptionValues(options, saved = {}) {
  const values = {};
  for (const option of options.values()) {
    const stored = Object.hasOwn(saved, option.name) ? saved[option.name] : option.defaultValue;
    values[option.name] = sanitizeUciOptionValue(option, stored);
  }
  if (options.has("Threads")) values.Threads = sanitizeUciOptionValue(options.get("Threads"), 1);
  if (options.has("UCI_Chess960")) values.UCI_Chess960 = false;
  return values;
}

export function getSearchCommand({ mode, depth, moveTimeMs }) {
  const parts = ["go"];
  if (mode === "depth" || mode === "both") parts.push("depth", String(Math.max(1, Math.floor(Number(depth) || 1))));
  if (mode === "time" || mode === "both") parts.push("movetime", String(Math.max(1, Math.floor(Number(moveTimeMs) || 1))));
  return parts.join(" ");
}
