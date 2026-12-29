/**
 * Константы ino2ubi — конвертер Arduino в блоки FLProg
 */
const VERSION = '2.26';
const LAST_UPDATED = '2026-12-29';
const LAST_UPDATED_LABEL = new Intl.DateTimeFormat('ru-RU', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC'
}).format(new Date(LAST_UPDATED));

// Keep the existing Core identifiers for saved projects and controls.
const DEFAULT_ARDUINO_CORE = '2.0.17';
const STM32F103_GROUPS = Object.freeze(['STM32F103x6', 'STM32F103xB', 'STM32F103xE', 'STM32F103xG']);
const DEFAULT_STM32F103_GROUP = 'STM32F103xB';
const ARDUINO_PROFILES = Object.freeze([
  Object.freeze({ board: 'ESP32', core: DEFAULT_ARDUINO_CORE, id: 'esp32-arduino-2.0.17' }),
  Object.freeze({ board: 'ESP32', core: '3.3.11', id: 'esp32-arduino-3.3.11', experimental: true }),
  Object.freeze({ board: 'ESP8266', core: '3.1.2', id: 'esp8266-arduino-3.1.2' }),
  Object.freeze({ board: 'STM32F103', architecture: 'stm32', provider: 'STMicroelectronics', core: '3.0.0', id: 'stm32f103-arduino-3.0.0' })
]);

const PRIMITIVE_TYPES = new Set([
  'int', 'long', 'unsigned long', 'bool', 'boolean', 'float', 'double',
  'byte', 'char', 'String', 'uint8_t', 'int16_t', 'uint16_t', 'int32_t', 'uint32_t'
]);

const TYPE_MAPPING = {
  'int': 'IntegerDataType',
  'long': 'LongDataType',
  'unsigned long': 'UnsignedLongDataType',
  'bool': 'BooleanDataType',
  'boolean': 'BooleanDataType',
  'float': 'FloatDataType',
  'double': 'FloatDataType',
  'byte': 'ByteDataType',
  'char': 'CharDataType',
  'String': 'StringDataType',
  'uint8_t': 'ByteDataType',
  'int16_t': 'IntegerDataType',
  'uint16_t': 'IntegerDataType',
  'int32_t': 'LongDataType',
  'uint32_t': 'UnsignedLongDataType'
};

function getTypeClassName(varType) {
  return TYPE_MAPPING[varType] || 'IntegerDataType';
}


// FIX22: FLProg SIXX numeric defaults are numbers, not C++ source literals.
// Accept ordinary Arduino/C++ integral literals, strip legal U/L/LL suffixes,
// and keep values exact (reject expressions and integers beyond JS safe range).
function normalizeCppIntegerDefault(raw, parameterName) {
  const source = String(raw == null ? '' : raw).trim();
  if (source.includes("'") && typeof window !== 'undefined' && window.ino2ubiNumberLiterals) {
    let value;
    try { value = window.ino2ubiNumberLiterals.parseInteger(source); }
    catch (error) { throw new Error('Некорректное целочисленное значение параметра ' + parameterName + ': ' + error.message); }
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER))
      throw new Error('Числовое значение параметра вне диапазона: ' + parameterName);
    return value.toString();
  }
  const m = /^([+-]?)(0[xX][0-9a-fA-F]+|0[bB][01]+|(?:0[0-7]+|[1-9][0-9]*|0))((?:[uU](?:[lL]{1,2})?|[lL]{1,2}[uU]?))?$/.exec(source);
  if (!m) throw new Error('Некорректное целочисленное значение параметра ' + parameterName + ': ' + source);
  const suffix = (m[3] || '').toLowerCase();
  if (suffix && !/^(?:u|ul|ull|l|ll|lu|llu)$/.test(suffix)) {
    throw new Error('Некорректное целочисленное значение параметра ' + parameterName + ': ' + source);
  }
  let value;
  try {
    const digits = m[2];
    value = /^0[0-7]+$/.test(digits) ? BigInt('0o' + digits.slice(1)) : BigInt(digits);
  } catch (_) {
    throw new Error('Некорректное целочисленное значение параметра ' + parameterName + ': ' + source);
  }
  if (m[1] === '-') value = -value;
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new Error('Целочисленное значение параметра ' + parameterName + ' выходит за безопасный диапазон: ' + source);
  }
  return value.toString();
}
