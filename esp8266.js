/* Preflight for the ESP8266 Arduino Core 3.1.2 bundled with FLProg 9.8.7.
 * These are source checks against the local headers/ABI, not a preprocessor. */
(function (root) {
  'use strict';

  const target = ARDUINO_PROFILES.find(profile => profile.board === 'ESP8266');
  const coreHeaders = new Set([
    'Arduino.h', 'Esp.h', 'ESP8266WiFi.h', 'ESP8266WebServer.h', 'ESP8266HTTPClient.h',
    'ESP8266httpUpdate.h', 'ESP8266HTTPUpdateServer.h', 'ESP8266mDNS.h', 'WiFiClient.h',
    'WiFiClientSecure.h', 'WiFiServer.h', 'WiFiUdp.h', 'BearSSLHelpers.h', 'ArduinoOTA.h',
    'DNSServer.h', 'EEPROM.h', 'FS.h', 'LittleFS.h', 'SD.h', 'SDFS.h', 'SPI.h', 'Wire.h',
    'Ticker.h', 'Updater.h', 'Servo.h', 'SoftwareSerial.h', 'I2S.h',
    'espnow.h', 'user_interface.h', 'coredecls.h', 'pgmspace.h',
    'math.h', 'stdint.h', 'stdlib.h', 'stdio.h', 'string.h', 'stdbool.h', 'limits.h',
    'stddef.h', 'algorithm', 'vector', 'string', 'functional', 'memory', 'array',
    'utility', 'type_traits', 'map', 'set', 'limits', 'cmath', 'cstring'
  ]);
  const otherHeaders = new Map([
    ['WiFi.h', 'ESP8266WiFi.h'], ['WebServer.h', 'ESP8266WebServer.h'],
    ['HTTPClient.h', 'ESP8266HTTPClient.h'], ['ESPmDNS.h', 'ESP8266mDNS.h'],
    ['HTTPUpdate.h', 'ESP8266httpUpdate.h'], ['Update.h', 'Updater.h'],
    ['SPIFFS.h', 'FS.h или LittleFS.h с учётом файловой системы проекта'],
    ['NetworkClient.h', 'WiFiClient.h'], ['NetworkClientSecure.h', 'WiFiClientSecure.h'],
    ['esp_now.h', 'espnow.h (API и сигнатуры отличаются)'],
    ['Preferences.h', 'способ хранения, совместимый с ESP8266'],
    ...['BLEDevice.h','BLEScan.h','BLEAdvertisedDevice.h','BLEServer.h','BLEUtils.h','BLE2902.h',
      'BLECharacteristic.h','BLEService.h'].map(header=>[header,'внешнее BLE-устройство. В ESP8266 нет встроенного BLE']),
    ['NimBLEDevice.h', 'внешнее BLE-устройство. В ESP8266 нет встроенного BLE'],
    ['BluetoothSerial.h', 'внешнее Bluetooth-устройство. В ESP8266 нет встроенного Bluetooth']
  ]);
  const esp32Headers = /^(?:freertos\/|driver\/|soc\/|esp_private\/|nvs(?:_flash)?\.h$|esp_(?:wifi|system|task_wdt|timer|heap_caps|bt|gap_ble_api|gattc_api)\.h$|ETH\.h$|SD_MMC\.h$|ESP32_NOW\.h$)/;
  const esp32Calls = /^(?:ledc(?:Setup|Attach(?:Pin|Channel)?|Detach(?:Pin)?|Write(?:Channel|Tone|Note)?|Read(?:Freq)?|ChangeFrequency|Fade(?:WithInterrupt(?:Arg)?)?)|timer(?:Begin|End|AttachInterrupt(?:Arg)?|DetachInterrupt|Alarm(?:Write|Enable|Disable)?|Start|Stop|Restart|Read(?:Micros|Millis|Seconds)?|Write|GetFrequency)|dac(?:Write|Disable)|touch(?:Read|AttachInterrupt(?:Arg)?|DetachInterrupt)|hallRead|xTaskCreatePinnedToCore|psramFound|esp_(?:task_wdt|wifi|timer|ble|bt)_\w+|nvs_(?:open|close|commit|get_\w+|set_\w+))$/;
  const esp32Types = /^(?:hw_timer_t|esp_now_recv_info_t|esp_now_send_info_t|esp_now_peer_info_t|esp_task_wdt_config_t|ARDUINO_EVENT_WIFI_\w+)$/;
  const legacyEsp32Events = new Set(['SYSTEM_EVENT_STA_START','SYSTEM_EVENT_STA_STOP','SYSTEM_EVENT_STA_CONNECTED',
    'SYSTEM_EVENT_STA_DISCONNECTED','SYSTEM_EVENT_STA_AUTHMODE_CHANGE','SYSTEM_EVENT_STA_GOT_IP','SYSTEM_EVENT_STA_LOST_IP']);
  const signatures = new Map([
    ['esp_now_add_peer', 5], ['esp_now_send', 3], ['timer1_attachInterrupt', 1],
    ['timer1_enable', 3], ['timer1_write', 1]
  ]);
  const timer1 = new Set(['timer1_isr_init', 'timer1_attachInterrupt', 'timer1_enable', 'timer1_write',
    'timer1_disable', 'timer1_detachInterrupt', 'initFlprogSystemTimer', 'setFlprogSystemTimerTickPeriod']);

  function callArity(source, tokens, opening) {
    let depth = 1;
    for (let i = opening + 1; i < tokens.length; i++) {
      if (tokens[i].text === '(') depth++;
      else if (tokens[i].text === ')' && --depth === 0) {
        return i === opening + 1 ? 0 : splitFunctionParameters(source.slice(tokens[opening].pos + 1, tokens[i].pos)).length;
      }
    }
  }

  function typeIssues(entries) {
    const issues = [];
    for (const [name, info] of entries) {
      if (!['input', 'output', 'parameter'].includes(info.role)) continue;
      const add = text => issues.push({ offset: info.position, text });
      if (info.type === 'double') {
        add('«' + name + '»: double занимает 64 бита на ESP8266. FloatDataType не сохраняет ширину double. Для контакта или параметра используйте float, если допустима его точность.');
        continue;
      }
      if (info.role !== 'parameter' || !['float', 'char'].includes(info.type)) continue;
      const choices = Array.isArray(info.choices) ? info.choices : [];
      const values = [['по умолчанию', info.default ?? info.value], ['минимум', info.minimumValue],
        ['максимум', info.maximumValue], ...choices.map(choice => ['вариант', choice?.value])];
      for (const [field, value] of values) {
        if (value == null) continue;
        let scalar;
        try { scalar = root.ino2ubiProfessional.validateParameterDefault(name, { type: info.type, default: value }); }
        catch (_) { continue; } // General validation reports malformed values.
        const n = Number(scalar);
        const rounded = Math.fround(n);
        const nonzero = /[1-9]/.test(scalar.split(/e/i, 1)[0]);
        const invalid = info.type === 'float' ? !Number.isFinite(rounded) || (nonzero && rounded === 0) : n < 0 || n > 255;
        if (invalid) add('«' + name + '», ' + field + ': ' + value + ' вне диапазона ESP8266 ' +
          (info.type === 'char' ? 'char (0…255).' : 'float без переполнения или округления до нуля.'));
      }
    }
    return issues;
  }

  function check(source, parsed, { multiple = false } = {}) {
    const code = String(source ?? '');
    const active = root.ino2ubiSyntax?.maskInactive(code) ?? code;
    const errors = [], warnings = [];
    const positions = new Map();
    const seen = new Set();
    function add(codeId, offset, message, warning = false) {
      const line = Number.isInteger(offset) && offset >= 0 && offset < code.length ? code.slice(0, offset).split('\n').length : null;
      const key = [codeId, line, message].join('/');
      if (seen.has(key)) return;
      seen.add(key);
      const fullMessage = 'ESP8266 Core ' + target.core + ' [ESP8266-' + codeId + ']' +
        (line === null ? ': ' : ' (строка ' + line + '): ') + message;
      (warning ? warnings : errors).push(fullMessage);
      if (line !== null) positions.set(fullMessage, offset);
    }
    const directives = cppDirectives(active);
    for (const directive of directives) {
      if (directive.kind !== 'include') continue;
      const match = /^#\s*include\s*(?:<([^>\r\n]+)>|"([^"\r\n]+)")/.exec(directive.raw);
      if (!match) {
        add('LIBRARY', directive.position, 'Макрос в #include не разрешается статически. Проверьте заголовок для ESP8266.', true);
        continue;
      }
      const header = match[1] ?? match[2];
      if (otherHeaders.has(header) || esp32Headers.test(header)) {
        const hint = otherHeaders.get(header);
        add('LIBRARY', directive.position, 'Заголовок ' + header + ' отсутствует в ESP8266 Core 3.1.2. ' +
          (hint ? 'Проверьте ' + hint + '.' : 'Выберите API и библиотеку для ESP8266.'), match[2] !== undefined);
      }
    }
    const tokens = cppTokens(maskCppDirectives(active, directives));
    const userFunctions = parsed?.functions ?? {};
    const userMacros = new Set(directives.filter(directive => directive.kind === 'define')
      .map(directive => cppMacroDefinition(directive.raw)?.name));
    const eventCandidates=new Set(tokens.filter(token=>legacyEsp32Events.has(token.text)).map(token=>token.text));
    const declarations=eventCandidates.size ? maskNonCode(active) : '';
    const knownEvents=new Set([...eventCandidates].filter(name=>!userMacros.has(name) &&
      !Object.hasOwn(parsed?.variables || {},name) && !new RegExp('\\benum\\b[^{}]*\\{[^}]*\\b'+name+'\\b').test(declarations)));
    for (const [index, { text, pos }] of tokens.entries()) {
      if (esp32Types.test(text)) add('API', pos, text + ' не объявлен в API ESP8266 Core 3.1.2.');
      if (knownEvents.has(text) && !['.','->','::'].includes(tokens[index-1]?.text))
        add('API',pos,text+' относится к API событий ESP32 и отсутствует в ESP8266 Core 3.1.2.');
      if (text === 'INPUT_PULLDOWN') add('API', pos, 'INPUT_PULLDOWN недоступен. GPIO16 имеет отдельный режим INPUT_PULLDOWN_16.');
      if (tokens[index + 1]?.text !== '(' || ['.', '->', '::'].includes(tokens[index - 1]?.text) ||
          Object.hasOwn(userFunctions, text) || userMacros.has(text)) continue;
      if (esp32Calls.test(text)) {
        const pwm = /^ledc/.test(text) ? ' Для PWM в этом Core есть analogWrite().' : '';
        add('API', pos, text + '() относится к ESP32.' + pwm);
      }
      if (signatures.has(text)) {
        const expected = signatures.get(text);
        const actual = callArity(active, tokens, index + 1);
        if (actual !== undefined && actual !== expected)
          add('API', pos, text + '() в ESP8266 Core 3.1.2 принимает ' + expected + ' аргумента(ов).');
      }
      if (multiple && timer1.has(text)) {
        add('RESOURCE', pos, text + '() использует единственный timer1. Назначьте одного владельца таймера или отключите многоразовость.', true);
      }
    }
    for (const issue of typeIssues([...Object.entries(parsed?.variables || {}),
      ...(parsed?.defines || []).map(info => [info.name, info])])) {
      add('TYPE', issue.offset, issue.text);
    }
    return { target, errors, warnings, positions, ok: errors.length === 0 };
  }

  root.ino2ubiEsp8266 = Object.freeze({ target, check, isCoreHeader: name => coreHeaders.has(name) });
})(window);
