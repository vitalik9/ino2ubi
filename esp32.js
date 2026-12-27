/* Preflight for ESP32 Arduino Core 2.0.17 (default) and 3.3.11 (selectable targets).
 * Run on source, before any conversion. Never silently rewrite an API.
 * Static diagnostics are advisory: they do not replace a C++ compilation.
 */
(function (root) {
  'use strict';

  const TARGET = Object.freeze({ board: 'ESP32', core: '2.0.17', id: 'esp32-arduino-2.0.17' });

  // Count top-level arguments in each call to a named function.
  // Masked input preserves nested parentheses, but ignores comment/string commas.
  function callArgumentCounts(masked, name) {
    const re = new RegExp('\\b' + name + '\\s*\\(', 'g');
    const results = [];
    let match;
    while ((match = re.exec(masked)) !== null) {
      let pos = re.lastIndex, depth = 1, count = 1, any = false;
      while (pos < masked.length && depth) {
        const ch = masked[pos++];
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 1) count++;
        else if (!/\s/.test(ch) && depth === 1) any = true;
      }
      if (!depth) results.push({ count: any ? count : 0, offset: match.index });
      re.lastIndex = pos;
    }
    return results;
  }

  // Identify synchronous network operations in user code. They are legal C++,
  // but running them inside the shared FLProg setup()/loop() can delay other blocks.
  // Only inspect calls on declared WiFiClient / WiFiClientSecure / HTTPClient
  // instances to avoid confusing unrelated objects with network clients.
  function checkBlockingNetworkCalls(source) {
    const code = String(source || '');
    const clean = maskNonCode(code);
    const instances = new Map();
    const definitions = /\b(?:WiFiClientSecure|WiFiClient|HTTPClient)\s*\*?\s*([A-Za-z_]\w*)\s*(?=[;=(])/g;
    let definition;
    while ((definition = definitions.exec(clean))) {
      const type = definition[0].match(/\b(WiFiClientSecure|WiFiClient|HTTPClient)\b/)[1];
      instances.set(definition[1], type);
    }
    const methods = {
      WiFiClient: {
        connect: 'Ожидание соединения и DNS может задержать общий цикл.',
        find: 'Поиск данных в потоке может ждать их до истечения тайм-аута.',
        findUntil: 'Поиск данных в потоке может ждать их до истечения тайм-аута.',
        parseInt: 'Ожидание числа в потоке может длиться до тайм-аута.',
        parseFloat: 'Ожидание числа в потоке может длиться до тайм-аута.',
        readString: 'Чтение строки может ждать данные до истечения тайм-аута.',
        readStringUntil: 'Чтение строки может ждать разделитель до истечения тайм-аута.',
        readBytes: 'Чтение заданного числа байтов может ожидать данные до тайм-аута.',
        readBytesUntil: 'Чтение байтов может ждать разделитель до истечения тайм-аута.',
        print: 'Отправка в сетевой сокет при перегрузке может ожидать место в буфере.',
        println: 'Отправка в сетевой сокет при перегрузке может ожидать место в буфере.',
        write: 'Передача данных в сокет при перегрузке может задерживать выполнение.'
      },
      HTTPClient: {
        GET: 'Выполняет синхронный HTTP-запрос с ожиданием сети и ответа.',
        POST: 'Выполняет синхронный HTTP-запрос с ожиданием сети и ответа.',
        PUT: 'Выполняет синхронный HTTP-запрос с ожиданием сети и ответа.',
        PATCH: 'Выполняет синхронный HTTP-запрос с ожиданием сети и ответа.',
        DELETE: 'Выполняет синхронный HTTP-запрос с ожиданием сети и ответа.',
        sendRequest: 'Выполняет синхронный HTTP-запрос с ожиданием сети и ответа.',
        getString: 'Может ожидать получения тела HTTP-ответа.'
      }
    };
    const warnings = [];
    const networkCalls = [];
    // Only aggregate calls directly written inside the FLProg loop() body.
    // Calls in helper functions are still warned about individually, but
    // we cannot prove those helpers run from loop() without control-flow analysis.
    let loopStart = -1, loopEnd = -1;
    const loopMatch = /\bvoid\s+loop\s*\(\s*(?:void\s*)?\)\s*\{/g.exec(clean);
    if (loopMatch) {
      loopStart = loopMatch.index + loopMatch[0].length;
      let nesting = 1, cursor = loopStart;
      while (cursor < clean.length && nesting > 0) {
        if (clean[cursor] === '{') nesting++;
        else if (clean[cursor] === '}') nesting--;
        cursor++;
      }
      if (nesting === 0) loopEnd = cursor - 1;
    }
    const calls = /\b([A-Za-z_]\w*)\s*(?:\.|->)\s*([A-Za-z_]\w*)\s*\(/g;
    let call;
    while ((call = calls.exec(clean))) {
      const receiver = call[1], method = call[2];
      const type = instances.get(receiver);
      if (!type) continue;
      const group = methods[type === 'HTTPClient' ? 'HTTPClient' : 'WiFiClient'];
      if (!Object.prototype.hasOwnProperty.call(group, method)) continue;
      const line = code.slice(0, call.index).split('\n').length;
      warnings.push('Сетевой вызов ' + receiver + '.' + method + '() на строке ' + line +
        ': ' + group[method] + ' В FLProg это может задержать выполнение других блоков.');
      if (call.index >= loopStart && call.index < loopEnd)
        networkCalls.push({ line, receiver, method });
    }
    if (networkCalls.length >= 2) {
      const first = networkCalls[0];
      warnings.push('Несколько потенциально блокирующих сетевых вызовов в loop() (начиная со строки ' +
        first.line + '): обнаружено ' + networkCalls.length +
        ' операций. Ожидания могут складываться и задерживать выполнение следующих блоков FLProg даже без delay().');
    }
    return { errors: [], warnings };
  }

  function checkEsp32Core2017(source, parsed) {
    const code = String(source || '');
    const directives = cppDirectives(code);
    const clean = maskCppDirectives(maskNonCode(code), directives);
    const includes = new Set(cppIncludeHeaders(code));
    const errors = [], warnings = [];
    const positions = new Map();
    const addError = (message, offset) => {
      if (!errors.includes(message)) errors.push(message);
      if (Number.isInteger(offset) && !positions.has(message)) positions.set(message, offset);
    };
    const addWarning = (message) => { if (!warnings.includes(message)) warnings.push(message); };
    const localFunctions = parsed?.functions || parseFunctions(code);
    const localMacros = new Set(directives.map(directive => cppMacroDefinition(directive.raw)?.name));
    const calls = name => Object.hasOwn(localFunctions, name) || localMacros.has(name) ? [] :
      callArgumentCounts(clean, name).filter(call => !/[.:>]\s*$/.test(clean.slice(0, call.offset)));

    for (const [name, advice] of [
      ['analogWriteFreq', 'Проверьте analogWriteFrequency() или настройте канал LEDC.'],
      ['analogWriteRange', 'Проверьте analogWriteResolution() и пересчитайте диапазон заполнения.'],
      ['timer1_enable', 'Для ESP32 используйте API timerBegin() и timerAlarmWrite().'],
      ['timer1_write', 'Сверьте аппаратный таймер ESP32 и единицы периода.'],
      ['timer1_attachInterrupt', 'Проверьте сигнатуру timerAttachInterrupt() в Core 2.0.17.']
    ]) {
      const [call] = calls(name);
      if (call) {
        const message = name + '(): штатный API ESP8266 недоступен в Arduino-ESP32 2.0.17. ' + advice;
        addWarning(message);
        positions.set(message, call.offset);
      }
    }

    const newCoreCalls = [
      ['ledcAttach', 'Используйте ledcSetup(channel, frequency, resolution) и ledcAttachPin(pin, channel).'],
      ['ledcAttachChannel', 'В Core 2.0.17 нужны ledcSetup() и ledcAttachPin().'],
      ['ledcDetach', 'В Core 2.0.17 используйте ledcDetachPin(pin).'],
      ['ledcOutputInvert', 'Функция появилась в Core 3.x; для 2.0.17 требуется другое решение.'],
      ['ledcFade', 'Функция из нового LEDC API; реализуйте плавное изменение через ledcWrite(channel, duty).'],
      ['ledcFadeWithInterrupt', 'Новый API Core 3.x недоступен в 2.0.17.'],
      ['ledcFadeWithInterruptArg', 'Новый API Core 3.x недоступен в 2.0.17.'],
      ['timerAlarm', 'Используйте timerAlarmWrite(timer, ticks, autoreload) и timerAlarmEnable(timer).']
    ];
    for (const [fn, advice] of newCoreCalls) {
      const [call] = calls(fn);
      if (call) addError(fn + '(): несовместимо с Arduino-ESP32 2.0.17. ' + advice, call.offset);
    }

    for (const call of calls('timerBegin')) {
      if (call.count !== 3)
        addError('timerBegin(): для Core 2.0.17 нужны 3 аргумента — timerBegin(timerIndex, divider, countUp).', call.offset);
    }
    for (const call of calls('timerAttachInterrupt')) {
      if (call.count !== 3)
        addError('timerAttachInterrupt(): для Core 2.0.17 нужны 3 аргумента — (timer, callback, edge).', call.offset);
    }

    // API, появившиеся только в Arduino-ESP32 3.x (в 2.0.17 их нет).
    const only3x = [
      ['rgbLedWrite', 'Функция Core 3.x; в 2.0.17 используйте neopixelWrite(pin, r, g, b).'],
      ['pinModeIsOutput', 'Функция Core 3.x.'],
      ['touchInterruptSetThresholdDirection', 'Функция Core 3.x.'],
      ['esp_task_wdt_reconfigure', 'Функция нового ESP-IDF 5.x; в 2.0.17 используйте esp_task_wdt_init(timeout_s, panic).']
    ];
    for (const [fn, advice] of only3x) {
      const [call] = calls(fn);
      if (call) addError(fn + '(): несовместимо с Arduino-ESP32 2.0.17. ' + advice, call.offset);
    }
    for (const [name, count, signature] of [
      ['ledcSetup', 3, 'channel, frequency, resolution'], ['ledcChangeFrequency', 3, 'channel, frequency, resolution'],
      ['analogWrite', 2, 'pin, value'], ['analogWriteFrequency', 1, 'frequency'], ['analogWriteResolution', 1, 'bits'],
      ['ledcAttachPin', 2, 'pin, channel'], ['timerAlarmWrite', 3, 'timer, ticks, autoreload'],
      ['esp_task_wdt_init', 2, 'timeout_s, panic']
    ]) for (const call of calls(name)) {
      if (call.count !== count)
        addError(name + '(): Core 2.0.17 ожидает ' + name + '(' + signature + ').', call.offset);
    }
    if (/\besp_task_wdt_config_t\b/.test(clean))
      addError('esp_task_wdt_config_t недоступен в Arduino-ESP32 2.0.17 (ESP-IDF 4.4); используйте esp_task_wdt_init(timeout_s, panic).');
    for (const header of ['Network.h', 'NetworkClient.h', 'NetworkClientSecure.h', 'NetworkServer.h', 'NetworkUdp.h', 'NetworkUDP.h', 'ESP_I2S.h', 'ESP_SR.h', 'Zigbee.h', 'Matter.h']) {
      if (includes.has(header))
        addError('#include <' + header + '>: заголовок Core 3.x отсутствует в 2.0.17. Используйте стандартные <WiFi.h>, <WiFiClient.h>, <WiFiClientSecure.h>, <WiFiUdp.h>, <WebServer.h>, <driver/i2s.h>.');
    }
    if (/\b(?:NetworkClient|NetworkClientSecure|NetworkServer|NetworkUDP|NetworkInterface)\b/.test(clean))
      addError('Классы Network* относятся к Core 3.x. В 2.0.17 используйте WiFiClient, WiFiClientSecure, WiFiServer, WiFiUDP.');
    if (/\bledcWriteTone\s*\(|\bledcWriteNote\s*\(/.test(clean))
      addWarning('ledcWriteTone()/ledcWriteNote(): в Core 2.0.17 первый аргумент — канал LEDC, а не GPIO.');
    if (/\bledcRead\s*\(/.test(clean))
      addWarning('ledcRead(): в Core 2.0.17 аргумент — канал LEDC, а не GPIO.');
    if (/\bSYSTEM_EVENT_\w+/.test(clean))
      addWarning('SYSTEM_EVENT_* устарели; в Core 2.0.17 используйте ARDUINO_EVENT_* (например ARDUINO_EVENT_WIFI_STA_GOT_IP).');
    if (/\bhallRead\s*\(/.test(clean))
      addWarning('hallRead(): доступен в 2.0.17 только на классическом ESP32 (не на S2/S3/C3/C6).');
    if (/\bWebServer\b/.test(clean) && !includes.has('WebServer.h'))
      addWarning('Используется WebServer без #include <WebServer.h>.');
    if (/\bHTTPClient\b/.test(clean) && !includes.has('HTTPClient.h'))
      addWarning('Используется HTTPClient без #include <HTTPClient.h>.');

    if (/\besp_now_register_send_cb\s*\(/.test(clean)) {
      const sendCbs = Object.values(parsed && parsed.functions || {}).filter(f => f && f.name !== 'setup' && f.name !== 'loop' &&
        new RegExp('\\besp_now_register_send_cb\\s*\\(\\s*' + String(f.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\)').test(clean));
      for (const cb of sendCbs) {
        const params = cb.parsed_params || [];
        const first = params[0] && params[0].type || '';
        if (params.length !== 2 || !/\buint8_t\b/.test(first) || !/\*/.test(first))
          addError('ESP-NOW callback ' + cb.name + ' отправки должен принимать (const uint8_t* mac, esp_now_send_status_t status) для Core 2.0.17.');
      }
    }
    if (/\besp_now_recv_info_t\b/.test(clean))
      addError('esp_now_recv_info_t недоступен в Arduino-ESP32 2.0.17. Используйте приёмный callback: void onRecv(const uint8_t* mac, const uint8_t* data, int len).');
    if (/\besp_now_send_info_t\b/.test(clean))
      addError('esp_now_send_info_t относится к более новому ESP-IDF; для Core 2.0.17 callback отправки принимает const uint8_t* mac.');
    if (/\bESP_NOW_Peer\b/.test(clean) || includes.has('ESP32_NOW.h'))
      addWarning('Библиотека ESP32_NOW.h / ESP_NOW_Peer не входит в стандартный ESP-NOW API Core 2.0.17. Используйте <esp_now.h> или проверьте установленную стороннюю библиотеку.');
    if (includes.has('ESP8266WiFi.h') || /\bESP8266WebServer\b/.test(clean))
      addError('Обнаружен код ESP8266. Для ESP32 используйте <WiFi.h> и WebServer (при необходимости).');

    if (/\bledcWrite\s*\(/.test(clean) && !/\bledcSetup\s*\(/.test(clean) &&
        !/\bledcAttachPin\s*\(/.test(clean)) {
      addWarning('ledcWrite() в Core 2.0.17 принимает номер канала, не GPIO. Убедитесь, что канал ранее настроен через ledcSetup и ledcAttachPin.');
    }
    if (/\bWiFi\s*\./.test(clean) && !includes.has('WiFi.h'))
      addWarning('В коде есть WiFi.*, но нет явного #include <WiFi.h>.');
    if (/\besp_now_(?:init|register_recv_cb|send|add_peer)\s*\(/.test(clean) &&
        !includes.has('esp_now.h'))
      addWarning('Используется ESP-NOW без явного #include <esp_now.h>.');

    const functions = Object.values(parsed && parsed.functions || {});
    if (/\besp_now_register_recv_cb\s*\(/.test(clean)) {
      const callbacks = functions.filter(f => f && f.name !== 'setup' && f.name !== 'loop' &&
        new RegExp('\\besp_now_register_recv_cb\\s*\\(\\s*' + String(f.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\)').test(clean));
      for (const callback of callbacks) {
        const params = callback.parsed_params || [];
        if (params.length !== 3 || !/\buint8_t\b/.test(params[0] && params[0].type || '') ||
            !/\*/.test(params[0] && params[0].type || '') || !/\bconst\b/.test(params[0] && params[0].type || '')) {
          addError('ESP-NOW callback ' + callback.name + ' должен принимать (const uint8_t* mac, const uint8_t* data, int len) для Core 2.0.17.');
        }
      }
      if (callbacks.length === 0)
        addWarning('ESP-NOW callback приёма не удалось сопоставить с распознанной функцией; проверьте её сигнатуру вручную.');
    }

    if (/\b(?:xTaskCreatePinnedToCore|attachInterrupt|esp_now_register_recv_cb)\s*\(/.test(clean))
      addWarning('Callbacks и FreeRTOS-задачи выполняются вне обычного loop; проверьте потокобезопасность и доступ к данным блока.');
    if (/\b(?:WiFi\.begin|WiFi\.mode|esp_now_init)\s*\(/.test(clean))
      addWarning('Инициализация Wi-Fi/ESP-NOW из нескольких FLProg-блоков может конфликтовать; назначьте одного владельца инициализации.');

    for (const warning of checkBlockingNetworkCalls(code).warnings) addWarning(warning);

    return { target: TARGET, errors, warnings, positions, ok: errors.length === 0 };
  }
  // API declarations from the Arduino-ESP32 3.3.11 tag and ESP-IDF v5.5.5.
  const removed3311 = {
    ledcSetup: 'Объедините настройку и привязку через ledcAttach или ledcAttachChannel.',
    ledcAttachPin: 'Настройте GPIO через ledcAttach или ledcAttachChannel.',
    ledcDetachPin: 'Сверьте ledcDetach(pin).',
    timerAlarmWrite: 'Сверьте timerAlarm(timer, ticks, autoreload, reloadCount) и единицы периода.',
    timerAlarmEnable: 'timerAlarm одновременно настраивает и включает alarm; проверьте момент запуска.',
    timerAlarmDisable: 'Проверьте жизненный цикл таймера и необходимое поведение остановки.',
    timerGetConfig: 'Проверьте конфигурацию GPTimer.',
    timerSetConfig: 'Проверьте конфигурацию GPTimer.',
    timerSetDivider: 'Сверьте частоту timerBegin и единицы отсчётов.',
    timerGetDivider: 'В новом API доступна фактическая частота timerGetFrequency.',
    timerSetCountUp: 'Проверьте направление счёта.',
    timerGetCountUp: 'Проверьте направление счёта.',
    timerSetAutoReload: 'Сверьте autoreload и reloadCount в timerAlarm.',
    timerGetAutoReload: 'Сверьте настройки alarm.',
    timerAlarmRead: 'Сохраняйте заданное значение alarm при необходимости.',
    timerAlarmReadMicros: 'Сверьте значение alarm и фактическую частоту.',
    timerAlarmReadSeconds: 'Сверьте значение alarm и фактическую частоту.',
    timerAttachInterruptFlag: 'Сверьте timerAttachInterrupt или timerAttachInterruptArg и требования ISR.',
    analogSetClockDiv: 'Сверьте частоту и режим ADC; прямой замены в Arduino API нет.',
    adcAttachPin: 'Проверьте настройку GPIO и режим ADC.',
    analogSetVRefPin: 'Проверьте опорное напряжение и калибровку ADC.',
    analogReadRaw: 'Сверьте шкалу сырых и калиброванных показаний.',
    hallRead: 'Встроенный датчик Холла больше не поддерживается.',
    rmtSetTick: 'Укажите частоту в rmtInit и пересчитайте длительности символов.',
    rmtWriteBlocking: 'Сверьте rmtWrite(pin, data, count, timeout_ms).',
    rmtLoop: 'Сверьте rmtWriteLooping и владение буфером.',
    rmtEnd: 'Проверьте завершение передачи и rmtDeinit(pin).',
    rmtBeginReceive: 'Сверьте rmtRead/rmtReadAsync и ожидание результата.',
    rmtReadData: 'Сверьте rmtRead/rmtReadAsync и число принятых символов.',
    rmtSetRxThreshold: 'Сверьте rmtSetRxMaxThreshold(pin, idle_thres_ticks).',
    rmtSetFilter: 'Сверьте rmtSetRxMinThreshold и длительность импульса.'
  };
  const signatures3311 = {
    ledcAttach: 'pin, frequency, resolution', ledcAttachChannel: 'pin, frequency, resolution, channel',
    ledcWrite: 'pin, duty', ledcWriteChannel: 'channel, duty', ledcRead: 'pin', ledcReadFreq: 'pin',
    ledcWriteTone: 'pin, frequency', ledcWriteNote: 'pin, note, octave', ledcChangeFrequency: 'pin, frequency, resolution',
    ledcDetach: 'pin', ledcOutputInvert: 'pin, invert', ledcFade: 'pin, startDuty, targetDuty, milliseconds',
    ledcFadeWithInterrupt: 'pin, startDuty, targetDuty, milliseconds, callback',
    ledcFadeWithInterruptArg: 'pin, startDuty, targetDuty, milliseconds, callback, arg',
    analogWrite: 'pin, value', analogWriteFrequency: 'pin, frequency', analogWriteResolution: 'pin, bits',
    timerBegin: 'frequency', timerAttachInterrupt: 'timer, callback', timerAttachInterruptArg: 'timer, callback, arg',
    timerAlarm: 'timer, ticks, autoreload, reloadCount', timerGetFrequency: 'timer',
    analogRead: 'pin', analogReadMilliVolts: 'pin', analogReadResolution: 'bits', analogSetPinAttenuation: 'pin, attenuation',
    analogSetAttenuation: 'attenuation', analogSetWidth: 'bits',
    rmtInit: 'pin, direction, memoryBlocks, frequency_Hz', rmtWrite: 'pin, data, count, timeout_ms',
    rmtWriteAsync: 'pin, data, count', rmtWriteLooping: 'pin, data, count',
    rmtRead: 'pin, data, countPointer, timeout_ms', rmtReadAsync: 'pin, data, countPointer',
    rmtSetRxMaxThreshold: 'pin, idleTicks', rmtSetRxMinThreshold: 'pin, filterTicks',
    rmtSetCarrier: 'pin, enable, level, frequency_Hz, dutyPercent', rmtDeinit: 'pin',
    esp_now_add_peer: 'peer', esp_now_register_recv_cb: 'callback', esp_now_register_send_cb: 'callback',
    esp_task_wdt_init: 'configPointer'
  };
  const core3311Functions = [...Object.keys(removed3311), ...Object.keys(signatures3311)];
  const target3311 = ARDUINO_PROFILES.find(profile => profile.core === '3.3.11');

  function core3311Usages(code, includes, functions, macros, bundledHeaders) {
    const methods = bundledHeaders.has('esp32-hal-rmt.h') ? {} : { rmt_obj_t: [] };
    const nativeBle = ![...bundledHeaders].some(header => /^BLE\w+\.h$/.test(header));
    const nativeNetwork = ![...bundledHeaders].some(header => /^(?:WiFi|Network)\w*\.h$/.test(header));
    if (nativeBle && [...includes].some(header => /^BLE(?:Device|Scan|AdvertisedDevice|Address|Characteristic|Server|Utils|2902|UUID)\.h$/.test(header))) {
      Object.assign(methods, {
        BLEScan: ['start', 'getResults', 'setAdvertisedDeviceCallbacks'],
        BLEAddress: ['toString'], BLEAdvertisedDevice: ['getAddress', 'getServiceUUID', 'getServiceDataUUID', 'getName', 'getManufacturerData', 'getServiceData', 'toString'],
        BLECharacteristic: ['getValue', 'setValue', 'toString'], BLEDevice: ['init', 'getValue', 'setValue', 'getScan'],
        BLEUUID: ['toString']
      });
    }
    if (nativeNetwork && [...includes].some(header => /^(?:WiFi|WiFiClient|WiFiClientSecure|WiFiServer|WiFiUdp|Network|NetworkClient|NetworkClientSecure|NetworkServer|NetworkUdp|NetworkUDP)\.h$/.test(header))) {
      for (const type of ['WiFiClient', 'WiFiClientSecure', 'WiFiUDP', 'NetworkClient', 'NetworkClientSecure', 'NetworkUDP'])
        methods[type] = ['flush'];
      for (const type of ['WiFiServer', 'NetworkServer']) methods[type] = ['available', 'write', 'print', 'println', 'stopAll'];
    }
    if (includes.has('ESP_I2S.h') && !bundledHeaders.has('ESP_I2S.h')) methods.I2SClass = ['begin', 'setPins'];
    const nativeFunctions = core3311Functions.filter(name =>
      !bundledHeaders.has('Arduino.h') &&
      !(/^ledc/.test(name) && bundledHeaders.has('esp32-hal-ledc.h')) &&
      !(/^timer/.test(name) && bundledHeaders.has('esp32-hal-timer.h')) &&
      !(/^(?:analog|adcAttachPin|hallRead)/.test(name) && bundledHeaders.has('esp32-hal-adc.h')) &&
      !(/^rmt/.test(name) && bundledHeaders.has('esp32-hal-rmt.h')) &&
      !(/^esp_now_/.test(name) && bundledHeaders.has('esp_now.h')) &&
      !(/^esp_task_wdt_/.test(name) && bundledHeaders.has('esp_task_wdt.h')));
    const catalog = { 'Arduino.h': { functions: nativeFunctions, methods, callbacks: {
      esp_now_register_recv_cb: 0, esp_now_register_send_cb: 0
    } } };
    const detected = root.ino2ubiLibraryApiUsage?.inspect(code, [], {
      board: 'ESP32', allOccurrences: true, apiCatalog: catalog, includeResultType: true, reportUnavailable: true
    });
    if (detected != null) return detected;
    // The syntax tree can be unavailable in non-UI callers or partial fragments.
    // Fall back only to simple unqualified calls; never infer a member receiver.
    const clean = maskCppDirectives(maskNonCode(code), cppDirectives(code));
    const calls = [];
    for (const name of nativeFunctions) {
      if (functions.some(fn => fn.name === name) || macros.has(name)) continue;
      for (const call of callArgumentCounts(clean, name)) {
        if (/[.:>]\s*$/.test(clean.slice(0, call.offset))) continue;
        if (/\b(?:void|bool|int|long|float|double|uint\w+|hw_timer_t\s*\*)\s+$/.test(clean.slice(0, call.offset))) continue;
        const open = clean.indexOf('(', call.offset + name.length);
        let end = open + 1, depth = 1;
        for (; end < clean.length && depth; end++) {
          if (clean[end] === '(') depth++;
          else if (clean[end] === ')') depth--;
        }
        const args = splitTopLevel(maskComments(code.slice(open + 1, end - 1)), ',');
        calls.push({ kind: 'function', symbol: name, subject: name, confirmed: true, offset: call.offset,
          arity: args.length, argumentTexts: args });
      }
    }
    return calls;
  }

  function checkEsp32Core3311(source, parsed, { preprocessed = false, bundledHeaders = new Set() } = {}) {
    const original = String(source || '');
    const code = preprocessed ? original : root.ino2ubiPlatformCompatibility?.inspect(original, target3311).definite ?? original;
    const directives = cppDirectives(code);
    const clean = maskCppDirectives(maskNonCode(code), directives);
    const includes = new Set(cppIncludeHeaders(code));
    const functions = Object.values(parseFunctions(code));
    const macros = new Set(directives.map(d => cppMacroDefinition(d.raw)?.name));
    const errors = [], warnings = [], positions = new Map(), advice = new Map();
    function add(severity, api, offset, reason, recommendation) {
      const line = Number.isInteger(offset) ? ' (строка ' + (original.slice(0, offset).split('\n').length) + ')' : '';
      const message = api + line + ': ESP32 Core 3.3.11. ' + reason + (recommendation ? ' ' + recommendation : '');
      const list = severity === 'error' ? errors : warnings;
      if (!list.includes(message)) list.push(message);
      if (Number.isInteger(offset) && !positions.has(message)) positions.set(message, offset);
      if (recommendation) advice.set(message, recommendation);
    }
    const argsFor = use => use.argumentTexts ?? use.arguments?.map(arg => maskComments(code.slice(arg.start, arg.end)).trim()) ?? [];
    const uses = core3311Usages(code, includes, functions, macros, bundledHeaders);
    // Resolve only the chain links with return types verified in 3.3.11.
    // The scoped usage reader has already proved the type of the inner receiver.
    for (const use of uses) {
      if (use.confirmed || use.kind !== 'method') continue;
      const inner = uses.find(item => item.confirmed && item.argumentSpan && item.argumentSpan.end < use.offset &&
        ((item.owner === 'BLEDevice' && item.symbol === 'getScan' && ['start', 'getResults'].includes(use.symbol) &&
          /^\s*->\s*$/.test(clean.slice(item.argumentSpan.end + 1, use.offset))) ||
         (item.owner === 'BLEAdvertisedDevice' && ['getAddress', 'getServiceUUID', 'getServiceDataUUID'].includes(item.symbol) &&
          use.symbol === 'toString' && /^\s*\.\s*$/.test(clean.slice(item.argumentSpan.end + 1, use.offset)))));
      if (inner) {
        const owner = inner.symbol === 'getScan' ? 'BLEScan' : inner.symbol === 'getAddress' ? 'BLEAddress' : 'BLEUUID';
        Object.assign(use, { confirmed: true, owner,
          subject: inner.subject + '()' + (owner === 'BLEScan' ? '->' : '.') + use.symbol });
      }
    }
    const calls = uses.filter(use => use.confirmed && ['function', 'method'].includes(use.kind) && Number.isInteger(use.arity));
    const simpleArgument = value => {
      if (/^(?:0[xX][\da-fA-F]+|\d+)[uUlL]*$/.test(value || '')) return value.replace(/[uUlL]+$/, '');
      return /^[A-Za-z_]\w*$/.test(value || '') ? value : undefined;
    };
    const oldChannels = new Set(calls.filter(use => use.symbol === 'ledcSetup' || use.symbol === 'ledcAttachPin')
      .map(use => simpleArgument(argsFor(use)[use.symbol === 'ledcSetup' ? 0 : 1])).filter(Boolean));
    const pins = new Set(calls.filter(use => ['ledcAttach', 'ledcAttachChannel'].includes(use.symbol))
      .map(use => simpleArgument(argsFor(use)[0])).filter(Boolean));
    const pinApis = new Set(['ledcWrite', 'ledcRead', 'ledcReadFreq', 'ledcWriteTone', 'ledcWriteNote', 'ledcChangeFrequency']);
    const normalizeType = value => {
      const type = String(value || '').trim().replace(/^::/, '');
      return (/[&*]/.test(type) ? type.replace(/(\*)\s*(?:(?:const|volatile)\s*)+$/, '$1') : type.replace(/\b(?:const|volatile)\b/g, ''))
        .replace(/\s+/g, '').replace(/^([\w:]+)const\*/, 'const$1*');
    };
    function callbackParams(text) {
      const name = /^&?\s*(?:::)?([A-Za-z_]\w*)$/.exec(text || '')?.[1];
      const definitions = functions.filter(fn => fn.name === name);
      if (definitions.length === 1) return { types: definitions[0].parsed_params.map(p => normalizeType(p.type)), result: definitions[0].return_type };
      const lambda = /^\[[^\]]*\]\s*\(([^()]*)\)(?:\s*->\s*(\w+))?/.exec(text || '');
      return lambda ? { types: parseFunctionParams(lambda[1]).map(p => normalizeType(p.type)), result: lambda[2] } : null;
    }
    function callback(use, text, expected, signature, aliases = {}) {
      const actual = callbackParams(text);
      if (!actual) {
        add('warning', use.subject, use.offset, 'Совместимость сигнатуры callback не подтверждена.', 'Проверьте ' + signature + '.');
        return;
      }
      const types = actual.types.map(type => aliases[type] || type);
      const result = normalizeType(actual.result);
      const knownType = type => /^(?:const)?(?:u?int(?:8|16|32|64)_t|unsignedchar|signedchar|char|int|unsignedint|bool|long|float|double|size_t|void|BLEScanResults|esp_now_recv_info_t|esp_now_send_info_t|wifi_tx_info_t|esp_now_send_status_t)(?:\*|&)?$/.test(type);
      if (types.length !== expected.length || (result && result !== 'void' && knownType(result))) {
        add('error', use.subject, use.offset, 'Сигнатура зарегистрированного callback несовместима.', 'Ожидается ' + signature + '.');
        return;
      }
      if ((!result || result === 'void') && types.every((type, index) => type === expected[index])) return;
      const knownMismatch = types.some((type, index) => type !== expected[index] && knownType(type));
      add(knownMismatch ? 'error' : 'warning', use.subject, use.offset,
        knownMismatch ? 'Тип аргумента зарегистрированного callback несовместим.' : 'Совместимость типов callback не подтверждена.',
        'Ожидается ' + signature + '.');
    }
    const stringMethods = {
      BLEAddress: ['toString'], BLEAdvertisedDevice: ['getName', 'getManufacturerData', 'getServiceData', 'toString'],
      BLECharacteristic: ['getValue', 'toString'], BLEDevice: ['getValue'], BLEUUID: ['toString']
    };
    for (const use of calls) {
      const { symbol: fn, offset, arity, owner } = use, args = argsFor(use);
      if (use.kind === 'function') {
        if (Object.hasOwn(removed3311, fn)) {
          add('error', fn + '()', offset, 'Функция отсутствует в API данного ядра.', removed3311[fn]);
          continue;
        }
        const signature = signatures3311[fn];
        if (signature && arity !== signature.split(',').length) {
          const recommendation = fn === 'rmtWrite' ? 'rmtWrite(pin, data, count, timeout_ms) теперь блокирует выполнение. Для прежнего неблокирующего режима проверьте rmtWriteAsync(pin, data, count).' :
            'Сверьте сигнатуру ' + fn + '(' + signature + ').';
          add('error', fn + '()', offset, 'Число аргументов (' + arity + ') не соответствует сигнатуре.', recommendation);
          continue;
        }
        if (pinApis.has(fn) && !pins.has(simpleArgument(args[0]))) {
          add('warning', fn + '()', offset,
            oldChannels.has(simpleArgument(args[0])) ? 'Аргумент использовался как канал LEDC; теперь ожидается GPIO.' :
              'Не подтверждено, что первый аргумент обозначает настроенный GPIO, а не канал LEDC.',
            fn === 'ledcWrite' ? 'Сверьте GPIO или явно используйте ledcWriteChannel(channel, duty).' : 'Сверьте GPIO, привязанный к каналу.');
        }
        if (fn === 'rmtInit' && (/^(?:true|false)$/.test(args[1]) || normalizeType(use.argumentTypes?.[1]) === 'bool'))
          add('error', fn + '()', offset, 'Направление имеет тип rmt_ch_dir_t вместо bool.', 'Выберите RMT_TX_MODE или RMT_RX_MODE согласно назначению.');
        if (fn.startsWith('rmt') && fn !== 'rmtInit' && normalizeType(use.argumentTypes?.[0]) === 'rmt_obj_t')
          add('error', fn + '()', offset, 'Вызов использует прежний handle rmt_obj_t вместо GPIO.', 'Сверьте пин, направление и жизненный цикл RMT.');
        if (fn === 'analogSetWidth')
          add('warning', fn + '()', offset, 'Декларация доступна только при CONFIG_IDF_TARGET_ESP32; выбранный SoC не подтверждён.',
            'Сверьте модель платы и требуемую шкалу ADC.');
        if (fn === 'esp_now_register_recv_cb')
          callback(use, args[0], ['constesp_now_recv_info_t*', 'constuint8_t*', 'int'],
            'void handler(const esp_now_recv_info_t* info, const uint8_t* data, int len)', { 'constunsignedchar*': 'constuint8_t*' });
        if (fn === 'esp_now_register_send_cb')
          callback(use, args[0], ['constesp_now_send_info_t*', 'esp_now_send_status_t'],
            'void handler(const esp_now_send_info_t* info, esp_now_send_status_t status)', { 'constwifi_tx_info_t*': 'constesp_now_send_info_t*' });
        continue;
      }
      if (owner === 'BLEScan') {
        if (fn === 'getResults' && arity !== 0 || fn === 'setAdvertisedDeviceCallbacks' && (arity < 1 || arity > 3)) {
          add('error', use.subject, offset, 'Число аргументов не соответствует BLEScan.', fn === 'getResults' ?
            'Сверьте getResults() с возвращаемым указателем BLEScanResults*.' :
            'Сверьте setAdvertisedDeviceCallbacks(callback[, wantDuplicates, shouldParse]).');
          continue;
        }
        let returnsPointer = fn === 'getResults';
        if (fn === 'start') {
          if (arity < 1 || arity > 3) {
            add('error', use.subject, offset, 'Число аргументов не соответствует перегрузкам BLEScan::start.', 'Сверьте синхронную и асинхронную сигнатуры.');
            continue;
          }
          const asynchronous = arity === 3 || (arity === 2 && callbackParams(args[1]));
          returnsPointer = arity === 1 || (arity === 2 && (/^(?:true|false)$/.test(args[1]) || normalizeType(use.argumentTypes?.[1]) === 'bool'));
          if (asynchronous) callback(use, args[1], ['BLEScanResults'], 'void handler(BLEScanResults results)');
          else if (!returnsPointer) add('warning', use.subject, offset, 'Перегрузка BLEScan::start не подтверждена.', 'У синхронной результат BLEScanResults*, у асинхронной результат bool и callback void(BLEScanResults).');
          if (asynchronous && use.resultType === 'BLEScanResults')
            add('error', use.subject, offset, 'Асинхронная перегрузка возвращает bool.', 'Проверьте статус запуска отдельно от результатов.');
        }
        if (returnsPointer && (use.resultType === 'BLEScanResults' && !/^\s*[*]/.test(use.resultDeclarator || '') ||
            use.argumentSpan && /^\s*\./.test(code.slice(use.argumentSpan.end + 1))))
          add('error', use.subject, offset, 'Результат имеет тип BLEScanResults*, а используется как объект по значению.', 'Проверьте указатель, доступ через -> и время жизни результатов сканера.');
      }
      if (stringMethods[owner]?.includes(fn) && normalizeType(use.resultType) === 'std::string')
        add('error', use.subject, offset, 'Метод возвращает Arduino String, объявление использует std::string.', 'Используйте String или явное преобразование с учётом длины и двоичных данных.');
      const stringArgument = owner === 'BLEDevice' && fn === 'init' ? 0 :
        owner === 'BLEDevice' && fn === 'setValue' ? 3 : owner === 'BLECharacteristic' && fn === 'setValue' && arity === 1 ? 0 : -1;
      if (stringArgument >= 0 && (normalizeType(use.argumentTypes?.[stringArgument]) === 'std::string' ||
          /^std\s*::\s*string\s*\(/.test(args[stringArgument] || '')))
        add('error', use.subject, offset, 'Строковый аргумент std::string не соответствует перегрузке с Arduino String.',
          'Выполните явное преобразование, учитывая длину и двоичные данные.');
      if (owner === 'I2SClass' && includes.has('ESP_I2S.h') &&
          (fn === 'begin' && (arity < 4 || arity > 6) || fn === 'setPins' && (arity < 3 || arity > 5)))
        add('error', use.subject, offset, 'Число аргументов не соответствует ESP_I2S.', fn === 'begin' ?
          'Сверьте begin(mode, rate, bits, slotMode[, slotMask, role]).' : 'Сверьте setPins(bclk, ws, dout[, din, mclk]).');
      if (/^(?:WiFi|Network)Client(?:Secure)?$/.test(owner) && fn === 'flush')
        add('warning', use.subject, offset, 'flush() больше не очищает приёмный буфер.', 'Если нужно отбросить принятые данные, проверьте clear().');
      if (/^(?:WiFi|Network)UDP$/.test(owner) && fn === 'flush')
        add('warning', use.subject, offset, 'UDP flush() устарел; в 3.3.11 он всё ещё вызывает clear().', 'При новом коде используйте clear().');
      if (/^(?:WiFi|Network)Server$/.test(owner)) {
        if (fn === 'available') add('warning', use.subject, offset, 'Метод available() устарел.', 'Для приёма нового соединения используйте accept().');
        else add('error', use.subject, offset, 'Этот метод отсутствует в NetworkServer.', 'Управляйте принятыми NetworkClient отдельно.');
      }
    }
    for (const use of uses.filter(use => use.confirmed && use.kind === 'class' && use.owner === 'rmt_obj_t'))
      add('error', 'rmt_obj_t', use.offset, 'Старый тип handle отсутствует в esp32-hal-rmt.h.', 'В новом Arduino RMT API операции адресуются по GPIO.');
    const callbackBases = {
      BLEAdvertisedDeviceCallbacks: { onResult: [['BLEAdvertisedDevice']] },
      BLEServerCallbacks: {
        onConnect: [['BLEServer*'], ['BLEServer*', 'esp_ble_gatts_cb_param_t*'], ['BLEServer*', 'ble_gap_conn_desc*']],
        onDisconnect: [['BLEServer*'], ['BLEServer*', 'esp_ble_gatts_cb_param_t*'], ['BLEServer*', 'ble_gap_conn_desc*']],
        onMtuChanged: [['BLEServer*', 'esp_ble_gatts_cb_param_t*'], ['BLEServer*', 'ble_gap_conn_desc*', 'uint16_t']]
      },
      BLECharacteristicCallbacks: {
        onRead: [['BLECharacteristic*'], ['BLECharacteristic*', 'esp_ble_gatts_cb_param_t*'], ['BLECharacteristic*', 'ble_gap_conn_desc*']],
        onWrite: [['BLECharacteristic*'], ['BLECharacteristic*', 'esp_ble_gatts_cb_param_t*'], ['BLECharacteristic*', 'ble_gap_conn_desc*']],
        onNotify: [['BLECharacteristic*']], onStatus: [['BLECharacteristic*', 'Status', 'uint32_t']]
        , onSubscribe: [['BLECharacteristic*', 'ble_gap_conn_desc*', 'uint16_t']]
      }
    };
    if (![...bundledHeaders].some(header => /^BLE\w+\.h$/.test(header)) && [...includes].some(header => /^BLE(?:Device|Scan|AdvertisedDevice|Server|Characteristic)\.h$/.test(header))) {
      root.ino2ubiSyntax?.withTree(code, tree => {
        function walk(node) {
          if (node.type === 'class_specifier' || node.type === 'struct_specifier') {
            const base = node.namedChildren.find(child => child.type === 'base_class_clause');
            const match = base && /^:\s*(?:(?:public|protected|private)\s+)?(BLE\w+Callbacks)\s*$/.exec(base.text);
            const signatures = match && Object.hasOwn(callbackBases, match[1]) ? callbackBases[match[1]] : null;
            if (signatures) {
              const body = node.childForFieldName('body');
              for (const member of body?.namedChildren || []) {
                const declarator = member.childForFieldName('declarator');
                const method = declarator?.childForFieldName('declarator');
                const params = declarator?.childForFieldName('parameters');
                const allowed = method && Object.hasOwn(signatures, method.text) ? signatures[method.text] : null;
                if (!allowed || !params) continue;
                const types = parseFunctionParams(params.text.slice(1, -1)).map(param => normalizeType(param.type));
                const returnType = normalizeType(member.childForFieldName('type')?.text);
                const correct = (!returnType || returnType === 'void') && allowed.some(signature => signature.join(',') === types.join(','));
                const api = match[1] + '::' + method.text;
                if (correct) {
                  if (types.some(type => /^(?:esp_ble_gatts_cb_param_t\*|ble_gap_conn_desc\*)$/.test(type))) add('warning', api, method.startIndex,
                    'Перегрузка зависит от конфигурации Bluedroid/NimBLE; совместимость не подтверждена.', 'Сверьте настройки BLE выбранной платы.');
                  continue;
                }
                const known = (returnType && ['bool', 'int', 'long', 'float', 'double'].includes(returnType)) || types.every(type => /^(?:const)?(?:BLE\w+|esp_ble_gatts_cb_param_t|ble_gap_conn_desc|uint16_t|uint32_t|Status|int|void)(?:\*|&)?$/.test(type));
                add(known ? 'error' : 'warning', api, method.startIndex,
                  known ? 'Сигнатура callback несовместима.' : 'Совместимость сигнатуры callback не подтверждена.',
                  'Ожидается ' + allowed.map(signature => 'void ' + method.text + '(' + signature.join(', ') + ')').join(' либо ') + '.');
              }
            }
          }
          node.namedChildren.forEach(walk);
        }
        walk(tree);
      });
    }
    for (const directive of directives) {
      if (directive.kind !== 'include') continue;
      const header = /^#\s*include\s*<([^>]+)>/.exec(directive.raw)?.[1];
      if (bundledHeaders.has(header) && /^(?:Arduino\.h|esp32-hal-[\w-]+\.h|esp_now\.h|esp_task_wdt\.h|ESP_I2S\.h|BLE\w+\.h|(?:WiFi|Network)\w*\.h)$/.test(header))
        add('warning', '#include <' + header + '>', directive.position, 'В UBI/UBL имеется собственный провайдер заголовка; совместимость с нативным API ядра не подтверждена.',
          'Проверьте заголовок, который действительно выбирает компилятор.');
      if (header === 'I2S.h' || header === 'driver/i2s.h') add('warning', '#include <' + header + '>', directive.position,
        'Совместимость старого I2S API не подтверждена.', 'Проверьте провайдера заголовка и ESP_I2S либо соответствующий драйвер IDF; режимы и буферы требуют сверки.');
      if (header === 'driver/rmt.h') add('warning', '#include <driver/rmt.h>', directive.position,
        'Совместимость legacy-драйвера RMT не подтверждена.', 'Сверьте выбранный драйвер IDF и жизненный цикл канала.');
    }
    if (includes.has('ESP8266WiFi.h') || /\bESP8266WebServer\b/.test(clean)) {
      const offset = directives.find(d => d.raw.includes('<ESP8266WiFi.h>'))?.position ?? clean.search(/\bESP8266WebServer\b/);
      add('error', 'Обнаружен код ESP8266', offset, 'Нужен API ESP32 в активной ветви.', 'Сверьте заголовки и сигнатуры.');
    }
    const resource = /\b(?:xTaskCreatePinnedToCore|attachInterrupt|esp_now_register_recv_cb)\s*\(/.exec(clean);
    if (resource) add('warning', resource[0].replace(/\s*\($/, '') + '()', resource.index, 'Callbacks и FreeRTOS-задачи требуют проверки потокобезопасности.');
    const wifi = /\b(?:WiFi\s*\.\s*(?:begin|mode)|esp_now_init)\s*\(/.exec(clean);
    if (wifi) add('warning', wifi[0].replace(/\s*\($/, '') + '()', wifi.index, 'Управление общим Wi-Fi/ESP-NOW должно иметь одного владельца.');
    for (const warning of checkBlockingNetworkCalls(code).warnings)
      if (!warnings.includes(warning)) warnings.push(warning);
    return { target: target3311, errors, warnings, positions, advice, ok: errors.length === 0 };
  }
  function checkEsp32Core(source, parsed, core, options) {
    if(core==='2.0.17') return checkEsp32Core2017(source,parsed);
    if(core==='3.3.11') return checkEsp32Core3311(source,parsed,options);
    throw new Error('Неизвестная версия Arduino ESP32 Core: '+core);
  }
  root.ino2ubiEsp32 = { target: TARGET, checkEsp32Core2017, checkEsp32Core3311, checkEsp32Core, callArgumentCounts, checkBlockingNetworkCalls };
})(typeof window !== 'undefined' ? window : globalThis);
