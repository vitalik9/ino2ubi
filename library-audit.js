/* FIX32: non-destructive #include dependency diagnostics. */
(function(root){
  'use strict';
  const inventory = root.ino2ubiFlprogHeaders || [];
  const known = new Map();
  for (const [path, library] of inventory) {
    const key = path.toLowerCase();
    if (!known.has(key)) known.set(key, []);
    if (!known.get(key).includes(library)) known.get(key).push(library);
  }
  const byBasename = new Map();
  for (const [path, library] of inventory) {
    const key = path.split('/').pop().toLowerCase();
    if (!byBasename.has(key)) byBasename.set(key, []);
    if (!byBasename.get(key).includes(library)) byBasename.get(key).push(library);
  }
  const core = new Set(['Arduino.h','math.h','stdint.h','stdlib.h','stdio.h','string.h','stdint.h',
    'stdbool.h','limits.h','stddef.h','stdint.h','algorithm','vector','string','functional',
    'memory','array','utility','type_traits','map','set','limits','cmath','cstring',
    'Preferences.h','WiFi.h','WiFiClient.h','WiFiServer.h','WiFiUdp.h','WebServer.h',
    'HTTPClient.h','HTTPUpdate.h','ESPmDNS.h','Update.h','SPI.h','Wire.h','EEPROM.h',
    'FS.h','SPIFFS.h','LittleFS.h','SD.h','SD_MMC.h','ETH.h','esp_now.h','esp_wifi.h',
    'esp_system.h','esp_task_wdt.h','esp_timer.h','driver/ledc.h','driver/gpio.h',
    'driver/uart.h','freertos/FreeRTOS.h','freertos/task.h','freertos/semphr.h']);
  const blockGenerated = new Set(['Arduino.h','flprogUtilites.h']);
  const esp = Object.freeze(['ESP32', 'ESP8266']);
  // Functional alternatives from the FLProg 9.8.7 inventory. Platform coverage
  // describes where to review the alternative, not compiler or API compatibility.
  const alternatives = new Map(Object.entries({
    'AsyncMqttClient.h': {
      platforms: esp, analog: 'FLProg_Network · FLProgNetworkMqttClient', headers: ['flprogNetwork.h'],
      limits: 'Сверьте модель событий, обслуживание pool(), QoS, идентификаторы пакетов и TLS.'
    },
    'PubSubClient.h': {
      platforms: esp, analog: 'FLProg_Network · FLProgNetworkMqttClient', headers: ['flprogNetwork.h'],
      limits: 'Сверьте транспорт, обслуживание pool(), callback, ограничения размера и QoS.'
    },
    'ESPAsyncTCP.h': {
      platforms: ['ESP8266'], analog: 'FLProg_Network · FLProgNetworkTcpClient / FLProgNetworkTcpServer',
      headers: ['flprogNetwork.h'], limits: 'Перенесите модель событий и буферизацию вручную, проверьте таймауты и TLS.'
    },
    'AsyncTCP.h': {
      platforms: ['ESP32'], analog: 'FLProg_Network · FLProgNetworkTcpClient / FLProgNetworkTcpServer',
      headers: ['flprogNetwork.h'], limits: 'Перенесите модель событий и буферизацию вручную, проверьте таймауты и TLS.'
    },
    'ESPAsyncWebServer.h': {
      platforms: esp, analog: 'FLProg_Network · FLProgNetworkHttpServer', headers: ['flprogNetwork.h'],
      limits: 'Сверьте маршруты, загрузки, асинхронные обработчики, WebSocket и SSE по используемым возможностям.'
    },
    'NTPClient.h': {
      platforms: esp, analog: 'FLProg_Network · FLProgNetworkNtp / FLProgNTP', headers: ['flprogNTP.h'],
      limits: 'Сверьте сетевой интерфейс, период обновления, часовой пояс и формат времени.'
    },
    'Ethernet.h': {
      platforms: esp, analog: 'FLProg_Network и RT_HW_09_ETHERNET', headers: ['flprogEthernet.h', 'RT_HW_ETHERNET.h'],
      limits: 'Сверьте контроллер Ethernet, SPI и CS, DHCP и операции сокетов для выбранной платы.'
    },
    'math.h': {
      category: 'system', platforms: esp, compatibility: 'keep', analog: null, headers: [],
      limits: 'Сохраните стандартный заголовок. Подтверждённых родных аналогов для рекомендации пока нет.'
    },
    'Arduino.h': {
      category: 'system', platforms: esp, compatibility: 'optional',
      analog: 'RT_HW_BASE и Flprog_Utilites', headers: ['RT_HW_BASE.h', 'flprogUtilites.h'],
      limits: 'Родные обёртки полезны для отдельных операций GPIO и времени. Сохраните необходимые типы и API Core.'
    },
    'Preferences.h': {
      category: 'system', platforms: ['ESP32'], compatibility: 'optional',
      analog: 'FLProg_EEPROM · FLProgInternalEEPROM', headers: ['flprogInternalEEPROM.h'],
      limits: 'EEPROM использует адреса. Перенос имён, типов и данных NVS требует отдельной схемы. Сохраняйте Preferences при необходимости NVS.'
    }
  }).map(([header, entry]) => [header, Object.freeze({
    category: 'third-party', compatibility: 'manual-adaptation', ...entry,
    platforms: Object.freeze(entry.platforms), headers: Object.freeze(entry.headers)
  })]));
  // Public include paths verified in the local FLProg 9.8.7 distribution.
  const flprog987 = new Map([
    ['Arduino.h', ['string.h']],
    ['flprogUtilites.h', ['Arduino.h', 'RT_HW_BASE.h']],
    ['RT_HW_ETHERNET.h', ['RT_HW_BASE.h']],
    ['flprogHardwarePwm.h', ['flprogUtilites.h']],
    ['flprogSystemHardwareTimer.h', ['flprogUtilites.h']],
    ['flprogInternalEEPROM.h', ['flprogEEPROM.h', 'EEPROM.h']],
    ['flprogEEPROM.h', ['flprogUtilites.h']],
    ['flprogExternalEEPROM.h', ['flprogEEPROM.h']],
    ['flprogUartBase.h', ['flprogUtilites.h']],
    ['flprogModbusRTU.h', ['flprogUartBase.h']],
    ['flprogModbusTCP.h', ['flprogEthernet.h']],
    ['flprogMqttUserBlocks.h', ['flprogNetwork.h']],
    ['flprogNetwork.h', ['service/flprogNetworkMqttClient.h', 'service/flprogNetworkHttpClient.h',
      'service/flprogNetworkHttpServer.h', 'service/flprogNetworkMqttBlockBridge.h']]
  ]);
  const stm32Catalog = root.ino2ubiStm32Catalog;
  const stm32System = new Set(stm32Catalog.system);
  const stm32Providers = new Map();
  for (const provider of stm32Catalog.providers) {
    for (const header of provider.headers) {
      if (!stm32Providers.has(header)) stm32Providers.set(header, []);
      stm32Providers.get(header).push(provider);
    }
  }
  const stm32EspOnly = new Set(stm32Catalog.espOnly);

  function resolveSTM32(header, bundled = new Map()) {
    const attached = [...(bundled.get(header) || [])];
    if (attached.length) return { kind: attached.length === 1 ? 'embedded' : 'ambiguous', providers: attached };
    if (stm32System.has(header)) return { kind: 'system', providers: [] };
    const providers = stm32Providers.get(header) || [];
    if (providers.length) return { kind: providers.length === 1 ? 'installed' : 'ambiguous', providers };
    if (stm32EspOnly.has(header)) return { kind: 'esp', providers: [] };
    if (known.has(header.toLowerCase()) || byBasename.has(header.split('/').pop().toLowerCase()))
      return { kind: 'reference', providers: [] };
    return { kind: 'missing', providers: [] };
  }
  function stm32DependencyProviders(name, bundled) {
    const key = name.toLowerCase();
    const attached = (bundled.providers || [...new Set([...bundled.values()].flatMap(providers => [...providers]))])
      .filter(provider => (provider.manifestName || provider.name).toLowerCase() === key);
    return attached.length ? attached : stm32Catalog.providers.filter(provider => provider.name.toLowerCase() === key);
  }
  function directDependencies(header, profile, bundled = new Map()) {
    if (profile?.board !== 'STM32F103') return flprog987.get(header) || [];
    return !bundled.has(header) && Object.hasOwn(stm32Catalog.dependencies, header) ? stm32Catalog.dependencies[header] : [];
  }
  function dependencies(headers, profile, bundled = new Map()) {
    const found = new Set(headers);
    for (const header of found) for (const dependency of directDependencies(header, profile, bundled)) found.add(dependency);
    return found;
  }
  function embeddedHeaders(libraries = []) {
    const headers = new Map(), providers = [];
    for (const { directory } of libraries) {
      if (!directory) continue;
      const entries = directory.entries || [];
      const manifest = entries.find(file => file.name === 'library' && file.extension === '.properties' && file.bytes);
      const manifestText = manifest ? new TextDecoder().decode(manifest.bytes) : '';
      const declarations = [...manifestText.matchAll(/^[ \t]*architectures[ \t]*=[ \t]*([^\r\n]*)/gmi)];
      const values = declarations.length === 1 ? declarations[0][1].split(',').map(value => value.trim().toUpperCase()) : [];
      const architectures = values.length && values.every(value => /^(?:\*|[A-Z0-9_-]+)$/.test(value)) ?
        [...new Set(values)] : [];
      const src = entries.find(entry => entry.name === 'src' && entry.entries);
      const sourceEntries = src ? src.entries : entries.filter(entry => !entry.entries || entry.name === 'utility');
      const property = name => {
        const matches = [...manifestText.matchAll(new RegExp('^[ \\t]*' + name + '[ \\t]*=[ \\t]*([^\\r\\n]*)', 'gmi'))];
        return matches.length === 1 ? matches[0][1].trim() : '';
      };
      const provider = { name: directory.name, manifestName: property('name') || directory.name, architectures, sourceEntries,
        version: property('version'), depends: property('depends') };
      providers.push(provider);
      function collect(items, prefix) {
        for (const entry of items) {
          const path = prefix + entry.name + (entry.extension || '');
          if (entry.entries) {
            collect(entry.entries, path + '/');
          } else if (/\.(?:h|hpp)$/.test(path)) {
            if (!headers.has(path)) headers.set(path, new Set());
            headers.get(path).add(provider);
          }
        }
      }
      collect(sourceEntries, '');
    }
    Object.defineProperty(headers, 'providers', { value: providers });
    return headers;
  }
  const embeddedIndexes = new WeakMap();
  function embeddedFiles(provider) {
    if (!embeddedIndexes.has(provider)) {
      const index = new Map();
      function collect(entries, prefix) {
        for (const entry of entries || []) {
          const path = prefix + entry.name + (entry.extension || '');
          if (entry.entries) collect(entry.entries, path + '/');
          else if (entry.bytes) index.set(path, entry);
        }
      }
      collect(provider.sourceEntries, '');
      embeddedIndexes.set(provider, index);
    }
    return embeddedIndexes.get(provider);
  }
  function relativeHeader(path, name) {
    const result = path.split('/').slice(0, -1);
    for (const part of name.replace(/\\/g, '/').split('/')) {
      if (part === '..') {
        if (!result.length) return undefined;
        result.pop();
      } else if (part && part !== '.') result.push(part);
    }
    return result.join('/');
  }
  function comparisonHeader(source, profile, completeScope) {
    const directives = cppDirectives(source);
    // A local or computed include can supply a different declaration or macro.
    if (directives.some(d => d.kind !== 'include' || d.depth || d.multiline ||
        !/^#\s*include\s*<[^>]+>\s*$/.test(d.raw))) return null;
    const headers = cppIncludeHeaders(source);
    if (profile.board === 'ESP8266' && headers.includes('Ticker.h')) headers.push('Arduino.h');
    const available = dependencies(headers);
    if (available.has('string.h')) return { name: '::strcmp' };
    if (available.has('cstring')) return { name: '::std::strcmp' };
    if (!completeScope || !headers.every(name => ['stdint.h', 'stddef.h', 'stdbool.h', 'limits.h'].includes(name))) return null;
    const first = cppTokens(maskCppDirectives(source, directives))[0];
    if (!first || directives.some(d => d.end > first.pos)) return null;
    const offset = source.lastIndexOf('\n', first.pos - 1) + 1;
    const newline = /\r\n/.test(source) ? '\r\n' : '\n';
    return { name: '::strcmp', include: { start: offset, end: offset, before: '', after: '#include <string.h>' + newline } };
  }
  // Global objects declared by the native storage headers. Only diagnose a
  // missing header when every visible include belongs to a closed prefix.
  const storage = [
    { object: 'EEPROM', header: 'EEPROM.h', methods: new Set(['begin','read','write','commit','end','get','put','length']) },
    { object: 'LittleFS', header: 'LittleFS.h', methods: new Set(['begin','open','exists','remove','rename','format','end']) },
    { object: 'SPIFFS', header: 'SPIFFS.h', board: 'ESP32', methods: new Set(['begin','open','exists','remove','rename','format','end']) }
  ];
  const knownPrefix = new Set(['Arduino.h','stdint.h','stddef.h','stdbool.h','limits.h', ...storage.map(item => item.header)]);
  function missingStorage(source, profile) {
    const directives = cppDirectives(source);
    const tokens = cppTokens(maskCppDirectives(source, directives));
    if (!tokens.length) return [];
    const includes = cppIncludeHeaders(source);
    const available = dependencies(includes);
    if (directives.some(d => d.kind !== 'include' || d.depth || d.multiline || d.position > tokens[0].pos ||
        !/^#\s*include\s*<[^>]+>\s*$/.test(d.raw)) ||
        includes.some(name => !knownPrefix.has(name) || (name === 'SPIFFS.h' && profile.board !== 'ESP32'))) return [];
    const last = directives.at(-1);
    const insert = last ? source.indexOf('\n', last.end) + 1 : source.lastIndexOf('\n', tokens[0].pos - 1) + 1;
    if (last && !insert) return [];
    const newline = /\r\n/.test(source) ? '\r\n' : '\n';
    return storage.flatMap(({ object, header, methods, board }) => {
      if ((board && board !== profile.board) || available.has(header)) return [];
      const uses = tokens.map((token, index) => token.text === object ? index : -1).filter(index => index >= 0);
      if (!uses.length || uses.some(index => ['.', '->', '::', '>', ':'].includes(tokens[index - 1]?.text) ||
          tokens[index + 1]?.text !== '.' || !methods.has(tokens[index + 2]?.text) || tokens[index + 3]?.text !== '(')) return [];
      return [{ object, header, offset: tokens[uses[0]].pos, insert, text: '#include <' + header + '>' + newline }];
    });
  }
  function group(name,libs) {
    if (libs.some(x=>/^RT_HW/i.test(x))) return 'rt_hw';
    if (libs.some(x=>/^Flprog_/i.test(x)||/^FLProg_/i.test(x))) return 'flprog';
    return /^RT_HW/i.test(name)?'rt_hw':/^(?:flprog|FLProg)/i.test(name)?'flprog':'other';
  }
  function libraryCategory(systemHeader, providers, alternative, embedded) {
    if (!embedded && (systemHeader || alternative?.category === 'system')) return 'system';
    const categories = new Set(providers.map(provider => {
      const family = group('', [provider]);
      return family === 'other' ? 'third-party' : family;
    }));
    if (categories.size === 1) return categories.values().next().value;
    return categories.size ? 'unknown' : alternative?.category || 'unknown';
  }
  function analyze(lines, { targetProfile, contexts = [], bundled = new Map() } = {}) {
    const board = ARDUINO_PROFILES.find(profile => profile.id === targetProfile)?.board;
    const isSTM32 = board === 'STM32F103';
    const isCoreHeader = isSTM32 ? name => {
      const found = resolveSTM32(name, bundled);
      return found.kind === 'system' || found.kind === 'installed' && found.providers[0].origin === 'core' && found.providers[0].reviewed;
    } :
      root.ino2ubiEsp8266 && targetProfile === root.ino2ubiEsp8266.target.id ?
        root.ino2ubiEsp8266.isCoreHeader : name => core.has(name);
    const includes=[]; const infos=[];
    const seen = new Map(), findings = new Map(), replacementReports = new Map();
    const report = (key, index, message, active) => {
      if (!findings.has(key) || (active && !findings.get(key).active)) findings.set(key, { index, message, active });
    };
    for (const [index, line] of (lines || []).entries()) {
      const m=maskComments(String(line)).match(/^\s*#\s*include\s*(?:<([^>\r\n]+)>|"([^"\r\n]+)")\s*$/);
      if (!m) continue;
      const name=(m[1] ?? m[2]).trim().replace(/\\/g,'/');
      const exact=known.get(name.toLowerCase())||[];
      const fallback=byBasename.get(name.split('/').pop().toLowerCase())||[];
      // Only exact path is definitive; basename match on nested paths is advisory.
      const resolution = isSTM32 ? resolveSTM32(name, bundled) : null;
      const libs = resolution?.providers.length ? resolution.providers.map(provider => provider.id || provider.name) : exact.length ? exact : fallback;
      const key = (m[1] === undefined ? '"' : '<') + name;
      const { active, branch } = contexts[index] || { active: true, branch: '' };
      const previous = seen.get(key) || [];
      const definiteDuplicate = active && previous.some(item => item.active);
      const duplicate = previous.some(item => item.active || active || item.branch === branch);
      seen.set(key, [...previous, { active, branch }]);
      const supplied=blockGenerated.has(name);
      const embedded=bundled.has(name);
      const systemHeader = isCoreHeader(name);
      let status='unknown';
      if (systemHeader) status='core';
      else if (resolution?.kind === 'embedded' || resolution?.kind === 'installed') status='archive-match';
      else if (resolution?.kind === 'ambiguous') status='ambiguous';
      else if (exact.length===1) status='archive-match';
      else if (exact.length>1) status='ambiguous';
      else if (fallback.length) status='different-path';
      const alternative = board === 'STM32F103' ? undefined : alternatives.get(name);
      const providers = embedded ? [...bundled.get(name)].map(provider => provider.name) : exact;
      const category = libraryCategory(systemHeader, providers, alternative, embedded);
      const info={name, library:libs.length===1?libs[0]:null, libraries:libs,
        group:group(name,libs),category,status,duplicate,suppliedByFlprog:supplied};
      includes.push(info);
      if (m[1] !== undefined && active && alternative?.platforms.includes(board) &&
          !replacementReports.has(name))
        replacementReports.set(name, { index, name, embedded, ...alternative });
      if (status==='ambiguous' && !isSTM32)
        report('path:'+key, index, 'Заголовок '+name+' встречается в нескольких библиотеках архива: '+libs.join(', ')+'. Проверьте выбор Arduino IDE.', active);
      else if (!isSTM32 && !embedded && status==='different-path')
        report('path:'+key, index, 'Заголовок '+name+' найден в архиве только по имени, но с другим относительным путём. Проверьте #include и расположение файла.', active);
      else if (!isSTM32 && !embedded && status==='unknown' && /^(?:flprog|FLProg|RT_HW)/i.test(name))
        report('path:'+key, index, 'Заголовок '+name+' отсутствует в каталоге загруженного архива; это не доказывает, что он отсутствует в FLProg.', active);
      if (duplicate)
        report('repeat:'+key, index, (definiteDuplicate ? 'Повторные #include: ' : 'Возможно, повторный #include: ') +
          name+'. Конвертер сохраняет исходные директивы без изменений.', definiteDuplicate);
    }
    const groups={flprog:[],rt_hw:[],other:[]};
    for(const item of includes) groups[item.group].push(item.name);
    if(groups.rt_hw.length)
      infos.push('Используется RT_HW: автоматической замены на Flprog_* нет, нужны реальные API и тест сборки.');
    if(groups.flprog.length)
      infos.push(isSTM32 ? 'Заголовки и метаданные Flprog_* сверены с локальным каталогом STM32duino 3.0.0.' :
        'Заголовки Flprog_* сверены только по каталогу libraries.rar; совместимость с Core подтвердит компиляция.');
    if(includes.some(x=>x.suppliedByFlprog))
      infos.push('Arduino.h / flprogUtilites.h обычно уже подключаются FLProg; исходные #include оставлены без изменений.');
    const reports = [...findings.values()];
    return {includes,groups,warnings: reports.map(item => item.message),infos,reports,
      replacementReports: [...replacementReports.values()]};
  }
  const replacementCatalog = Object.freeze(Object.fromEntries(alternatives));
  root.ino2ubiLibraryAudit=Object.freeze({analyze, dependencies, embeddedHeaders, missingStorage, comparisonHeader, replacementCatalog, resolveSTM32, stm32DependencyProviders, directDependencies, embeddedFiles, relativeHeader});
})(window);
