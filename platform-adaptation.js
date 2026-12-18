/* Confirmed, atomic replacements for the common subsets of the native cores.
 * Rules inspect C++ tokens and emit source ranges. The editor decides when to
 * apply a plan and retains the complete previous workspace. */
(function (root) {
  'use strict';

  const rules = [
    {
      id: 'wifi-sta', headers: { ESP8266: 'ESP8266WiFi.h', ESP32: 'WiFi.h' },
      reason: 'Заголовок Wi-Fi для подтверждённого общего подмножества STA.',
      inspect: inspectWifi
    },
    {
      id: 'http-server', headers: { ESP8266: 'ESP8266WebServer.h', ESP32: 'WebServer.h' },
      types: { ESP8266: 'ESP8266WebServer', ESP32: 'WebServer' },
      reason: 'Нативный тип простого HTTP-сервера с тем же конструктором и вызовами.',
      inspect: inspectServer
    }
  ];
  const manualHeaders = new Map([
    ['espnow.h', 'ESP-NOW требует сверки ролей, структуры пира и сигнатур callback.'],
    ['esp_now.h', 'ESP-NOW требует сверки ролей, структуры пира и сигнатур callback.'],
    ['ESP32_NOW.h', 'Обёртка ESP-NOW ESP32 не имеет подтверждённой прямой замены.'],
    ['ESPAsyncTCP.h', 'Асинхронный транспорт и его зависимости требуют ручной сверки.'],
    ['AsyncTCP.h', 'Асинхронный транспорт и его зависимости требуют ручной сверки.'],
    ['AsyncMqttClient.h', 'Проверьте совместимый асинхронный транспорт MQTT на целевой платформе.'],
    ['ESP8266HTTPClient.h', 'У HTTPClient различаются перегрузки begin() и контракт getString().'],
    ['HTTPClient.h', 'У HTTPClient различаются перегрузки begin() и контракт getString().'],
    ['ESP8266mDNS.h', 'У mDNS различаются обслуживание и обновление.'],
    ['ESPmDNS.h', 'У mDNS различаются обслуживание и обновление.'],
    ['ESP8266httpUpdate.h', 'Проверьте параметры OTA и библиотеку обновления вручную.'],
    ['HTTPUpdate.h', 'Проверьте параметры OTA и библиотеку обновления вручную.'],
    ['SPIFFS.h', 'Проверьте API и совместимость формата файловой системы.'],
    ['Preferences.h', 'Проверьте формат и правила хранения. Для ESP8266 прямой замены NVS нет.'],
    ['WiFiClientSecure.h', 'Проверьте TLS, сертификаты и тип сетевого клиента.'],
    ['BLEDevice.h', 'На ESP8266 нет встроенного BLE. Требуется явное решение по оборудованию.'],
    ['BluetoothSerial.h', 'На ESP8266 нет встроенного Bluetooth. Требуется явное решение по оборудованию.']
  ]);
  const unsafeApi = /^(?:(?:timer1_|timerAlarm|ledc|esp_now_|esp_task_wdt_|esp_wifi_|xTaskCreate)\w*|timerBegin|timerAttachInterrupt|analogWriteFreq|analogWriteRange|analogWriteFrequency|analogWriteResolution|dacWrite|touchRead|hallRead|WiFiEventHandler|WiFiEventStationMode\w*|esp_now_peer_info_t|esp_now_recv_info_t|INPUT_PULLDOWN(?:_16)?|ADC_MODE)$/;
  const integerLiteral = /^(?:\d+|0[xX][\da-fA-F]+)[uUlL]*$/;

  function argsAt(source, tokens, first) {
    if (tokens[first]?.text !== '(') return undefined;
    let depth = 1;
    for (let i = first + 1; i < tokens.length; i++) {
      if (tokens[i].text === '(') depth++;
      else if (tokens[i].text === ')' && --depth === 0) {
        const between = source.slice(tokens[first].pos + 1, tokens[i].pos);
        return { end: i, args: splitFunctionParameters(maskComments(between)) };
      }
    }
  }

  function stringLiteral(source) {
    const tokens = [...cppLexemes(source)];
    return tokens.length === 1 && ['literal', 'raw'].includes(tokens[0].kind) && /^(?:R)?"/.test(tokens[0].text);
  }

  function readInclude(directive) {
    // The same-length mask gives an exact range for the header bytes.
    const match = /^[ \t]*#[ \t]*include[ \t]*(?:<([^>\r\n]+)>|"([^"\r\n]+)")/.exec(maskComments(directive.source));
    if (!match) return { start: directive.position, dynamic: true };
    const header = match[1] ?? match[2];
    const start = directive.position + match[0].length - header.length - 1;
    return { header, start, end: start + header.length, quoted: match[2] !== undefined };
  }

  function at(ranges, offset) {
    let lo = 0, hi = ranges.length;
    while (lo < hi) {
      const middle = (lo + hi) >>> 1;
      if (ranges[middle].end <= offset) lo = middle + 1;
      else hi = middle;
    }
    return ranges[lo]?.active;
  }

  // Only the two reference cores are covered by this structural rule. The
  // old shared_ptr registration has no general equivalent in ESP32. Require
  // a persistent global handle, a single setup registration and a named
  // callback whose payload is not used. Runtime task context still needs review.
  const stationEvents = new Map([
    ['onStationModeGotIP', ['WiFiEventStationModeGotIP', 'ARDUINO_EVENT_WIFI_STA_GOT_IP']],
    ['onStationModeDisconnected', ['WiFiEventStationModeDisconnected', 'ARDUINO_EVENT_WIFI_STA_DISCONNECTED']],
    ['onStationModeConnected', ['WiFiEventStationModeConnected', 'ARDUINO_EVENT_WIFI_STA_CONNECTED']]
  ]);

  function inspectStationEvents(context) {
    const { source, tokens, mode, macros, directives } = context;
    const structural = maskCppDirectives(maskNonCode(source), cppDirectives(source));
    const entries = {}, functions = parseFunctions(source, entries);
    const edits = [], covered = new Set();
    const handles = tokens.filter(t => t.text === 'WiFiEventHandler' && mode(t.pos) !== 'inactive');
    const registrations = tokens.filter(t => stationEvents.has(t.text) && mode(t.pos) !== 'inactive');
    if (!handles.length || handles.length !== registrations.length || !entries.setup ||
        macros.some(t => /^(?:WiFi|WiFiEvent\w*|wifi_event_id_t|arduino_event_id_t|onEvent|onStationMode\w*|ARDUINO_EVENT_\w+)$/.test(t.text))) return;
    const used = name => tokens.filter(t => t.text === name && mode(t.pos) !== 'inactive');
    const macroUses = name => macros.some(t => t.text === name) || directives.some(d => d.kind === 'undef' && mode(d.position) !== 'inactive' && cppTokens(d.raw).some(t => t.text === name));
    if (tokens.some(t => mode(t.pos) !== 'inactive' && /^(?:wifi_event_id_t|arduino_event_id_t|ARDUINO_EVENT_\w+)$/.test(t.text)) ||
        directives.some(d => d.kind === 'undef' && mode(d.position) !== 'inactive' && /\b(?:WiFi|WiFiEvent\w*|onEvent|onStationMode\w*)\b/.test(d.raw))) return;
    const allBoth = list => list.every(t => mode(t.pos) === 'both');
    const identifiers = /^[A-Za-z_]\w*$/;
    function replace(t, after) { edits.push({ start: t.pos, end: t.pos + t.text.length, after }); covered.add(t.pos); }
    // Require top-level handle declarations, not local/RAII or member handles.
    const declarations = new Map();
    for (const handle of handles) {
      const i = tokens.indexOf(handle), name = tokens[i + 1];
      const before = tokens[i - 1]?.text;
      const prefix = structural.slice(0, handle.pos);
      if ((prefix.match(/\{/g) || []).length !== (prefix.match(/\}/g) || []).length ||
          ![undefined, ';', '}', 'static'].includes(before) ||
          !identifiers.test(name?.text || '') || tokens[i + 2]?.text !== ';' ||
          !allBoth(tokens.slice(i, i + 3)) || used(name.text).length !== 2 || macroUses(name.text) || declarations.has(name.text)) return;
      declarations.set(name.text, handle);
    }
    for (const method of registrations) {
      const i = tokens.indexOf(method), handle = tokens[i - 4], wifi = tokens[i - 2], callback = tokens[i + 2];
      if (!declarations.has(handle?.text) || tokens[i - 3]?.text !== '=' || wifi?.text !== 'WiFi' ||
          tokens[i - 1]?.text !== '.' || tokens[i + 1]?.text !== '(' || !identifiers.test(callback?.text || '') ||
          tokens[i + 3]?.text !== ')' || tokens[i + 4]?.text !== ';' ||
          ![';', '{'].includes(tokens[i - 5]?.text) || !allBoth(tokens.slice(i - 4, i + 5))) return;
      const setup = entries.setup;
      if (handle.pos <= setup.bodyOpen || method.pos >= setup.end) return;
      const bodyPrefix = structural.slice(setup.bodyOpen + 1, handle.pos);
      if ((bodyPrefix.match(/\{/g) || []).length !== (bodyPrefix.match(/\}/g) || []).length) return;
      const [payload, event] = stationEvents.get(method.text);
      const fn = functions[callback.text];
      if (!fn || !['void', 'static void'].includes(fn.return_type) || used(callback.text).length !== 2 || macroUses(callback.text) ||
          fn.end > setup.start || mode(fn.start) !== 'both') return;
      const nameToken = used(callback.text).find(t => t.pos >= fn.start && t.pos < fn.bodyOpen);
      const j = tokens.indexOf(nameToken), open = tokens[j + 1];
      if (open?.text !== '(' || tokens[j + 2]?.text !== 'const' || tokens[j + 3]?.text !== payload || tokens[j + 4]?.text !== '&') return;
      const param = tokens[j + 5], named = param?.text !== ')', close = tokens[j + (named ? 6 : 5)];
      if (close?.text !== ')' || (named && (!identifiers.test(param?.text || '') ||
          cppTokens(fn.body).some(t => t.text === param.text)))) return;
      // Do not remove comments or directives from a callback signature.
      const first = tokens[j + 2], last = tokens[j + 4];
      if (!allBoth(tokens.slice(j, j + (named ? 7 : 6))) ||
          !/^const\s+\w+\s*&$/.test(source.slice(first.pos, last.pos + 1)) ||
          cppDirectives(source).some(d => d.position >= fn.start && d.position < fn.end)) return;
      edits.push({ start: first.pos, end: last.pos + 1, after: 'arduino_event_id_t' + (named && param.pos === last.pos + 1 ? ' ' : '') });
      covered.add(tokens[j + 3].pos);
      replace(declarations.get(handle.text), 'wifi_event_id_t');
      declarations.delete(handle.text);
      replace(method, 'onEvent');
      edits.push({ start: callback.pos + callback.text.length, end: callback.pos + callback.text.length, after: ', ' + event });
      covered.add(wifi.pos);
    }
    if (declarations.size || tokens.some(t => mode(t.pos) !== 'inactive' &&
        /^(?:WiFiEvent\w*|onStationMode\w*|onSoftAPMode\w*|onWiFiModeChange|onEvent|removeEvent)$/.test(t.text) && !covered.has(t.pos))) return;
    return { edits, covered, offset: registrations[0].pos };
  }

  function inspectWifi(context) {
    const { source, tokens, mode, eventPlan, directives } = context;
    const failures = [];
    const reads = new Set(['isConnected', 'localIP', 'SSID']);
    function credential(arg, offset) {
      if (stringLiteral(arg)) return true;
      if (!/^[A-Za-z_]\w*$/.test(arg)) return false;
      const definitions = directives.filter(d => d.kind === 'define' && mode(d.position) !== 'inactive' && cppMacroDefinition(d.raw)?.name === arg);
      if (definitions.length !== 1 || mode(definitions[0].position) !== 'both' || definitions[0].position >= offset ||
          directives.some(d => d.kind === 'undef' && mode(d.position) !== 'inactive' && cppTokens(d.raw).some(t => t.text === arg))) return false;
      const macro = cppMacroDefinition(definitions[0].raw);
      return macro.parameters === null && stringLiteral(macro.value);
    }
    function equalityAt(index) {
      const a = tokens[index], b = tokens[index + 1];
      return a && b && a.pos + a.text.length === b.pos && ['==', '!='].includes(a.text + b.text);
    }
    function startsComparison(index) {
      const previous = tokens[index - 1]?.text;
      return ['return', '(', ',', '?', ':', '&&', '||'].includes(previous) ||
        (previous === '=' && !['=', '!', '<', '>'].includes(tokens[index - 2]?.text));
    }
    function endsComparison(index) {
      return [';', ')', ',', '?', ':', '&&', '||'].includes(tokens[index]?.text);
    }
    for (const [index, token] of tokens.entries()) {
      if (mode(token.pos) === 'inactive' || eventPlan?.covered.has(token.pos)) continue;
      if (/^(?:ESP8266WiFiClass|WiFiClass|WiFiClient(?:Secure)?|WiFiServer|WiFiUDP|BearSSL|NetworkClient(?:Secure)?|WL_DISCONNECTED|WL_WRONG_PASSWORD|wl_status_t)$/.test(token.text)) {
        failures.push({ offset: token.pos, message: token.text + ' требует сверки типов, транспорта или значений статуса Wi-Fi.' });
      }
      if (/^(?:WiFiEvent\w*|wifi_event_id_t|arduino_event_id_t|onStationMode\w*|onSoftAPMode\w*|onWiFiModeChange)$/.test(token.text))
        failures.push({ offset: token.pos, message: token.text + ' требует структурной адаптации регистрации или данных события.' });
      if (token.text !== 'WiFi') continue;
      const method = tokens[index + 2]?.text;
      const call = tokens[index + 1]?.text === '.' && argsAt(source, tokens, index + 3);
      if (mode(token.pos) === 'both' && call) {
        const before = tokens[index - 1]?.text;
        const after = tokens[call.end + 1]?.text;
        const statusCompared = method === 'status' && !call.args.length && (
          (startsComparison(index) && equalityAt(call.end + 1) &&
            tokens[call.end + 3]?.text === 'WL_CONNECTED' && endsComparison(call.end + 4)) ||
          (startsComparison(index - 3) && tokens[index - 3]?.text === 'WL_CONNECTED' &&
            equalityAt(index - 2) && endsComparison(call.end + 1)));
        const statement = before === '{' || before === '}' || before === ';';
        const begin = method === 'begin' && statement && after === ';' &&
          call.args.length === 2 && call.args.every(arg => credential(arg, token.pos));
        const stationMode = method === 'mode' && statement && after === ';' &&
          call.args.length === 1 && call.args[0] === 'WIFI_STA';
        if ((reads.has(method) && !call.args.length) || statusCompared || begin || stationMode) continue;
      }
      failures.push({ offset: token.pos, message: 'Использование WiFi' + (method && tokens[index + 1]?.text === '.' ? '.' + method : '') +
        ' выходит за подтверждённое подмножество Wi-Fi. Заголовок нужно сверить вручную.' });
    }
    return { failures, edits: eventPlan?.edits || [] };
  }

  function inspectServer(context, rule) {
    const { source, tokens, mode, from, to } = context;
    const failures = [], edits = [];
    const type = rule.types[from];
    const targetType = rule.types[to];
    const names = new Map();
    for (const [index, token] of tokens.entries()) {
      if (![type, targetType].includes(token.text) || mode(token.pos) === 'inactive') continue;
      const before = tokens[index - 1]?.text;
      const beforeType = before === 'static' ? tokens[index - 2]?.text : before;
      const name = tokens[index + 1];
      const ctor = argsAt(source, tokens, index + 2);
      const defaultCtor = tokens[index + 2]?.text === ';';
      const portCtor = ctor && tokens[ctor.end + 1]?.text === ';' && ctor.args.length === 1 &&
        integerLiteral.test(ctor.args[0]) && Number(ctor.args[0].replace(/[uUlL]+$/, '')) >= 1 &&
        Number(ctor.args[0].replace(/[uUlL]+$/, '')) <= 65535;
      if (token.text !== type || mode(token.pos) !== 'both' || !/^[A-Za-z_]\w*$/.test(name?.text || '') ||
          (beforeType && ![';', '{', '}'].includes(beforeType)) || !(defaultCtor || portCtor) || names.has(name.text)) {
        failures.push({ offset: token.pos, message: 'Нужна ручная сверка объявления ' + token.text + ' и его конструктора.' });
        continue;
      }
      names.set(name.text, name.pos);
      edits.push({ start: token.pos, end: token.pos + type.length, after: targetType });
    }
    const callbacks = new Set(Object.values(parseFunctions(source)).filter(fn =>
      fn.return_type === 'void' && /^(?:void)?$/.test(fn.params.trim())).map(fn => fn.name));
    const noArgs = new Set(['begin', 'handleClient', 'close', 'stop']);
    for (const [index, token] of tokens.entries()) {
      if (!names.has(token.text) || names.get(token.text) === token.pos || mode(token.pos) === 'inactive') continue;
      const method = tokens[index + 2]?.text;
      const call = tokens[index + 1]?.text === '.' && argsAt(source, tokens, index + 3);
      if (mode(token.pos) === 'both' && call && !['.', '->', '::'].includes(tokens[index - 1]?.text)) {
        const args = call.args;
        const handler = args.at(-1);
        const route = method === 'on' && stringLiteral(args[0] ?? '') &&
          (args.length === 2 || (args.length === 3 && /^HTTP_(?:GET|POST)$/.test(args[1]))) &&
          (callbacks.has(handler) || /^\[\s*\]\s*(?:\(\s*\)\s*)?\{/.test(handler || ''));
        const response = method === 'send' && args.length === 3 && /^[1-5]\d\d$/.test(args[0]) &&
          args.slice(1).every(stringLiteral);
        if ((noArgs.has(method) && !args.length) || route || response) continue;
      }
      failures.push({ offset: token.pos, message: 'Использование сервера «' + token.text + '» требует ручной проверки' +
        (method && tokens[index + 1]?.text === '.' ? ' (' + method + ')' : '') + '.' });
    }
    return { failures, edits };
  }

  function plan(source, origin, target) {
    target = ARDUINO_PROFILES.find(profile => profile.id === target?.id);
    const from = origin?.board;
    const to = target?.board;
    const sourceProfiles = ARDUINO_PROFILES.filter(profile => profile.board === from && (!origin.id || profile.id === origin.id));
    if (!sourceProfiles.length || !target || from === to) {
      throw new Error('Выберите исходную и целевую платформы ESP8266 и ESP32.');
    }
    const diagnostics = [], edits = [];
    const seen = new Set();
    const line = offset => source.slice(0, offset).split('\n').length;
    function note(offset, message, kind = 'manual') {
      const key = [offset, message, kind].join('/');
      if (seen.has(key)) return;
      seen.add(key);
      diagnostics.push({ offset, line: line(offset), message, kind });
    }
    const variants = [...sourceProfiles, target].map(profile => root.ino2ubiPlatformDetection.branchRanges(source, profile));
    if (variants.some(variant => !variant.valid)) {
      note(0, 'Структура условных директив повреждена. Исправьте #if/#endif перед адаптацией.');
      return { source, output: source, edits, diagnostics };
    }
    function mode(offset) {
      const modes = variants.map(variant => at(variant.ranges, offset));
      if (modes.every(active => active === true)) return 'both';
      if (modes.every(active => active === false)) return 'inactive';
      if (modes.some(active => active === undefined)) return 'unknown';
      return 'platform';
    }
    const directives = cppDirectives(source);
    const includes = directives.filter(directive => directive.kind === 'include').map(readInclude);
    const tokens = cppTokens(maskCppDirectives(source, directives));
    // Macro bodies are outside the scope of safe token substitutions.
    const macros = directives.filter(directive => directive.kind === 'define' && mode(directive.position) !== 'inactive')
      .flatMap(directive => cppTokens(maskNonCode(directive.source)).map(token => ({ ...token, pos: token.pos + directive.position })));
    const context = { source, tokens, mode, from, to, macros, directives };
    const eventPlan = origin.id === 'esp8266-arduino-3.1.2' && target.id === 'esp32-arduino-2.0.17' ? inspectStationEvents(context) : undefined;
    let appliedEvents;
    for (const rule of rules) {
      const original = includes.filter(include => include.header === rule.headers[from] && mode(include.start) !== 'inactive');
      const selected = original.filter(include => mode(include.start) === 'both');
      for (const include of original) if (mode(include.start) !== 'both') {
        note(include.start, 'Условная ветвь с ' + include.header + ' сохранена. Проверьте целевую ветвь.',
          at(variants.at(-1).ranges, include.start) === false ? 'note' : 'manual');
      }
      // An explicit source header is normally required. For a verified event
      // pattern the core types establish the dependency even if a library
      // previously included it transitively. Insert only in the leading
      // unconditional include group, never through a macro or branch.
      let insert;
      if (!selected.length && rule.id === 'wifi-sta' && eventPlan && !original.length &&
          !includes.some(i => i.dynamic || ['WiFi.h', 'ESP8266WiFi.h'].includes(i.header)) &&
          !macros.some(t => /^(?:WiFi|WiFiEvent\w*|WIFI_STA|WL_\w+)$/.test(t.text))) {
        const first = directives[0];
        if (first?.kind === 'include' && !first.depth && mode(first.position) === 'both' &&
            !maskComments(source.slice(0, first.position)).trim()) {
          const newline = source.includes('\r\n') ? '\r\n' : '\n';
          insert = { start: first.position, end: first.position, after: '#include <WiFi.h>' + newline };
        }
      }
      if (!selected.length && !insert) continue;
      const other = includes.some(include => include.header === rule.headers[to] && mode(include.start) !== 'inactive');
      if (other || (!insert && (selected.length !== 1 || selected[0].quoted))) {
        note(selected[0]?.start ?? insert.start, 'Неоднозначное подключение ' + rule.headers[from] + ' или локальный заголовок в кавычках.');
        continue;
      }
      const relevantMacro = macros.find(token => rule.types ?
        Object.values(rule.types).includes(token.text) || /^(?:HTTP_GET|HTTP_POST|begin|handleClient|on|send|close|stop)$/.test(token.text) :
        /^(?:WiFi|WiFiClient(?:Secure)?|WiFiEvent\w*|WL_\w+|WIFI_STA|begin|mode|status|isConnected|localIP|SSID)$/.test(token.text));
      if (relevantMacro) {
        note(relevantMacro.pos, 'Зависимость от ' + rule.headers[from] + ' скрыта в макросе. Проверьте его вручную.');
        continue;
      }
      const checked = rule.inspect({ ...context, eventPlan: rule.id === 'wifi-sta' ? eventPlan : undefined }, rule);
      if (checked.failures.length) {
        for (const issue of checked.failures) note(issue.offset, issue.message);
        continue;
      }
      if (rule.types && !checked.edits.length) {
        note(selected[0].start, 'Не найдена подтверждённая форма объявления HTTP-сервера.');
        continue;
      }
      const headerEdit = insert || { start: selected[0].start, end: selected[0].end, after: rule.headers[to] };
      if (rule.id === 'wifi-sta' && eventPlan) {
        appliedEvents = eventPlan;
        note(eventPlan.offset, 'Сигнатуры и регистрация событий STA адаптированы. Проверьте выполнение callback в отдельной задаче ESP32, синхронизацию данных и снятие регистрации при повторной инициализации.');
      }
      for (const edit of [headerEdit, ...checked.edits]) {
        edits.push({ ...edit, before: source.slice(edit.start, edit.end), line: line(edit.start), rule: rule.id, reason: appliedEvents && rule.id === 'wifi-sta' && edit !== headerEdit ? 'Структурная адаптация регистрации события STA; контекст выполнения требует ручной проверки.' : rule.reason });
      }
    }
    const hasWifiHeader = Boolean(appliedEvents) || includes.some(include => ['WiFi.h', 'ESP8266WiFi.h'].includes(include.header) && mode(include.start) !== 'inactive');
    for (const include of includes) {
      if (mode(include.start) === 'inactive') continue;
      if (include.dynamic) note(include.start, 'Заголовок вычисляется макросом. Проверьте зависимость для целевой платформы.');
      else if (['ESPAsyncTCP.h', 'AsyncTCP.h', 'AsyncMqttClient.h'].includes(include.header) && at(variants.at(-1).ranges, include.start) !== false) {
        const transport = to === 'ESP32' ? 'AsyncTCP' : 'ESPAsyncTCP';
        const previous = from === 'ESP32' ? 'AsyncTCP' : 'ESPAsyncTCP';
        note(include.start, include.header + ' · ' + (include.header === 'AsyncMqttClient.h' ?
          'Библиотека поддерживает обе платформы; проверьте версию и транспорт ' + transport + '.' :
          'Целевой транспорт: ' + transport + '. Проверьте наличие совместимой версии и используемый API; ' + previous + ' нельзя автоматически переносить по одному имени заголовка.'));
      }
      else if (manualHeaders.has(include.header) && at(variants.at(-1).ranges, include.start) !== false)
        note(include.start, include.header + ' · ' + manualHeaders.get(include.header));
      else if (!rules.some(rule => Object.values(rule.headers).includes(include.header)) &&
          /esp8266|esp32/i.test(include.header) && at(variants.at(-1).ranges, include.start) !== false)
        note(include.start, 'Проверьте совместимость платформенного заголовка ' + include.header + ' с целевой платформой.');
    }
    const scanned = [...tokens, ...macros];
    const wifiWithoutHeader = [];
    for (const [index, token] of scanned.entries()) {
      if (at(variants.at(-1).ranges, token.pos) === false) continue;
      if (unsafeApi.test(token.text) && !appliedEvents?.covered.has(token.pos)) note(token.pos, 'Проверьте вручную API «' + token.text + '». Сигнатуры или поведение платформ различаются.');
      if (!hasWifiHeader && token.text === 'WiFi') wifiWithoutHeader.push(token.pos);
      if (/^(?:D[0-8]|A0|LED_BUILTIN)$/.test(token.text))
        note(token.pos, 'Проверьте соответствие вывода «' + token.text + '» целевой плате.');
      if (token.text === 'ESP' && scanned[index + 1]?.text === '.' &&
          /^(?:getChipId|getEfuseMac|getResetReason)$/.test(scanned[index + 2]?.text || ''))
        note(token.pos, 'Проверьте смысл и представление результата ESP.' + scanned[index + 2].text + '() на целевой платформе.');
    }
    if (wifiWithoutHeader.length) note(wifiWithoutHeader[0], 'WiFi используется без явного платформенного заголовка (строки ' + [...new Set(wifiWithoutHeader.map(line))].join(', ') + '). Проверьте зависимость вручную.');
    edits.sort((a, b) => a.start - b.start);
    diagnostics.sort((a, b) => a.offset - b.offset);
    let output = '', cursor = 0;
    for (const edit of edits) {
      if (edit.start < cursor) throw new Error('Пересекающиеся правила адаптации.');
      output += source.slice(cursor, edit.start) + edit.after;
      cursor = edit.end;
    }
    return { source, output: output + source.slice(cursor), edits, diagnostics };
  }

  root.ino2ubiPlatformAdaptation = Object.freeze({ plan });
})(window);
