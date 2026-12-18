/* Read-only replacement plans. No rule applies source or package changes. */
(function (root) {
  'use strict';
  const { replacementCatalog } = root.ino2ubiLibraryAudit;
  const targetCores = ARDUINO_PROFILES.filter(profile =>
    profile.id === 'esp32-arduino-2.0.17' || profile.id === 'esp8266-arduino-3.1.2');
  const automaticModes = Object.freeze(['direct', 'adapter']);
  const notCompiled = Object.freeze({ status: 'not-run', profiles: Object.freeze([]) });
  const pool = Object.freeze(['Обслуживать FLProgNetworkInterface::pool() в основном цикле.']);
  const eepromPool = Object.freeze(['Вызывать FLProgInternalEEPROM::pool() для завершения отложенной записи.']);
  const noService = Object.freeze([]);

  // Argument and result transformations are descriptions, not executable edits.
  const conversion = (kind, detail) => Object.freeze({ kind, detail });
  const identity = conversion('identity', 'Сохранить аргументы или результат без преобразования.');
  const rewrite = detail => conversion('rewrite', detail);
  const bridge = detail => conversion('adapter', detail);
  const type = (owner, target, args, returns) => mapping(owner, '$type', target, 'manual', args, returns);
  function mapping(owner, member, target, mode, args, returns) {
    return Object.freeze({ owner, member, target, mode, arguments: args, returns, requiresAdapter: mode === 'adapter' });
  }
  const nativeService = rewrite('Создать экземпляр и привязать его к FLProgNetworkInterface с выбранным маршрутом.');
  const stateInsteadOfCallback = bridge('Отслеживать событие после обслуживания сети и определить, какие аргументы можно передать обработчику.');
  const noCallbackResult = rewrite('Сигнатура и результат регистрации меняются. Исходную цепочку вызовов сохранить отдельно.');
  const mqttPublishResult = rewrite('Обработать bool приёма к отправке. Для API с ID пакета нельзя восстановить этот ID из bool.');

  const tcpMappings = [
    type('AsyncClient', 'FLProgNetworkTcpClient', nativeService, identity),
    type('AsyncServer', 'FLProgNetworkTcpServer', nativeService, identity),
    mapping('AsyncClient', 'connect', 'FLProgNetworkTcpClient::connect', 'adapter', identity,
      bridge('Сопоставить uint8_t статуса запуска с состоянием после pool(), вместо приведения результата к bool.')),
    mapping('AsyncClient', 'onData', 'FLProgNetworkTcpClient::available/read', 'adapter',
      bridge('Читать доступные байты из сервиса. Адаптеру нужны собственный буфер и правила его времени жизни.'), noCallbackResult),
    mapping('AsyncServer', 'onClient', 'FLProgNetworkTcpServer::takeNewClient', 'adapter',
      stateInsteadOfCallback, rewrite('Работать с указателем на слот родного сервера вместо AsyncClient*.'))
  ];
  const definitions = {
    'AsyncMqttClient.h': {
      library: 'AsyncMqttClient', version: '0.8.2', service: pool,
      dependencies: ['Проверить выбранный AsyncTCP или ESPAsyncTCP, конфигурацию брокера и TLS-транспорт.'],
      mappings: [
        type('AsyncMqttClient', 'FLProgNetworkMqttClient', nativeService, identity),
        mapping('AsyncMqttClient', 'connected', 'FLProgNetworkMqttClient::connected', 'direct', identity, identity),
        mapping('AsyncMqttClient', 'publish', 'FLProgNetworkMqttClient::publish', 'adapter',
          bridge('Только QoS 0. Передать тему, payload, длину и retained в новом порядке.'), mqttPublishResult),
        mapping('AsyncMqttClient', 'subscribe', 'FLProgNetworkMqttClient::subscribe', 'adapter',
          bridge('При подтверждённом QoS 0 передать только фильтр.'), mqttPublishResult),
        mapping('AsyncMqttClient', 'onMessage', 'FLProgNetworkMqttClient::setMessageCallback', 'adapter',
          bridge('Принять const char*, const uint8_t*, size_t и retained. Прежние QoS, index и total из родного callback не восстанавливаются.'), noCallbackResult)
      ]
    },
    'PubSubClient.h': {
      library: 'PubSubClient', version: '2.8 (эталон API)', service: pool,
      dependencies: ['Проверить реализацию исходного Client и доступность родного транспорта.'],
      mappings: [
        type('PubSubClient', 'FLProgNetworkMqttClient', nativeService, identity),
        mapping('PubSubClient', 'connect', 'FLProgNetworkMqttClient::connect', 'adapter',
          bridge('Настроить ID и учётные данные до connect(). Вариант Last Will не покрыт.'),
          bridge('Проверять принятие запроса и установленную сессию отдельно.')),
        mapping('PubSubClient', 'publish', 'FLProgNetworkMqttClient::publish', 'adapter',
          bridge('Различать строковую и буферную формы, передать длину и retained.'), mqttPublishResult),
        mapping('PubSubClient', 'loop', 'FLProgNetworkInterface::pool', 'adapter', identity,
          bridge('Родной цикл обслуживает интерфейс. Использовать отдельную проверку состояния MQTT.')),
        mapping('PubSubClient', 'setCallback', 'FLProgNetworkMqttClient::setMessageCallback', 'adapter',
          bridge('Сопоставить типы параметров и дополнительное поле retained.'), noCallbackResult)
      ]
    },
    'AsyncTCP.h': { library: 'AsyncTCP', version: '1.1.1', service: pool, mappings: tcpMappings,
      dependencies: ['Проверить зависящие от AsyncTCP клиенты и отсутствие конфликта заголовков TCP.'] },
    'ESPAsyncTCP.h': { library: 'ESPAsyncTCP', version: '1.2.0', service: pool, mappings: tcpMappings,
      dependencies: ['Проверить зависящие от ESPAsyncTCP клиенты, вариант TLS и конфликт заголовков TCP.'] },
    'ESPAsyncWebServer.h': {
      library: 'ESPAsyncWebServer', version: '1.2.3', service: pool,
      dependencies: ['Проверить используемый AsyncTCP/ESPAsyncTCP и альтернативный слушатель.'],
      mappings: [
        type('AsyncWebServer', 'FLProgNetworkHttpServer', nativeService, identity),
        mapping('AsyncWebServer', 'on', 'FLProgNetworkHttpServer::addHandler', 'adapter',
          bridge('Учитывать перестановку URI, callback и метода. Callback получает FLProgNetworkHttpServer*.'), noCallbackResult),
        mapping('AsyncWebServerRequest', 'send', 'FLProgNetworkHttpServer::send', 'adapter',
          bridge('Сопоставление ограничено подтверждённой текстовой формой ответа.'),
          rewrite('Проверить bool постановки ответа вместо исходного void.'))
      ]
    },
    'NTPClient.h': {
      library: 'NTPClient', version: '3.2.1 (эталон API)', service: pool,
      dependencies: ['Проверить исходный UDP, локальный порт и маршрутизацию.'],
      mappings: [
        type('NTPClient', 'FLProgNetworkNtp', nativeService, identity),
        mapping('NTPClient', 'forceUpdate', 'FLProgNetworkNtp::syncNow', 'adapter', identity,
          bridge('Различать принятие запроса и результат обмена, доступный после pool().')),
        mapping('NTPClient', 'setTimeOffset', 'FLProgNetworkNtp::setTimeZone', 'adapter',
          bridge('Преобразовать секунды в минуты только при доказуемой эквивалентности смещения.'),
          rewrite('Вместо void учитывать bool установки зоны.')),
        mapping('NTPClient', 'getDay', 'FLProgNetworkNtp::localDateTime().weekDay', 'manual',
          rewrite('Сверить ожидаемую зону и DST.'),
          rewrite('Извлечь uint8_t дня недели из структуры.'))
      ]
    },
    'Ethernet.h': {
      library: 'Ethernet', service: pool,
      dependencies: ['Проверить чип, SPI, CS, сетевой профиль и реальные клиенты/слушатели.'],
      mappings: [
        type('EthernetClass', 'FLProgWiznetInterface / RT_HW_ETH', rewrite('Настроить отдельный интерфейс, CS и шину.'), identity),
        type('EthernetClient', 'FLProgEthernetClient', nativeService, identity),
        mapping('EthernetClass', 'begin', 'FLProgWiznetInterface::begin', 'manual',
          rewrite('Разделить настройку MAC, DHCP или IP и запуск.'), rewrite('Различать состояние pool() и результат получения адреса.')),
        mapping('EthernetServer', 'available', 'FLProgNetworkTcpServer::availableClient', 'adapter',
          bridge('Перейти на опрос родного TCP-сервера.'),
          bridge('Вместо значения EthernetClient использовать указатель на слот с его временем жизни.'))
      ]
    },
    'Arduino.h': {
      library: 'Arduino Core', service: noService,
      mappings: [
        mapping(undefined, 'digitalRead', 'FlprogDiscreteInputPin::digitalRead', 'manual',
          rewrite('Передать пин и режим экземпляру.'), rewrite('Сверить bool, подтяжку и инверсию.')),
        mapping(undefined, 'analogRead', 'FlprogAnalogInputPin::analogRead', 'manual',
          rewrite('Привязать объект к пину.'), rewrite('Сверить нормализованный uint16_t с исходной шкалой ADC.'))
      ]
    },
    'math.h': { library: 'Стандартная математическая библиотека', service: noService, mappings: [] },
    'Preferences.h': {
      library: 'ESP32 Preferences', service: eepromPool,
      dependencies: ['Проверить раздел NVS, пространства имён, схему адресов и сохранённые данные.'],
      mappings: [
        type('Preferences', 'FLProgInternalEEPROM', rewrite('Задать размер и начальное значение адресного буфера.'), identity),
        mapping('Preferences', 'getInt', 'FLProgInternalEEPROM::readLong', 'manual',
          rewrite('Сопоставить ключ с адресом, определить значение при отсутствии данных.'), identity),
        mapping('Preferences', 'putInt', 'FLProgInternalEEPROM::saveLong', 'manual',
          rewrite('Сопоставить ключ с адресом и выбрать схему отложенной записи.'), rewrite('Родной вызов возвращает void вместо количества байтов.'))
      ]
    }
  };

  const rules = Object.freeze(Object.fromEntries(Object.entries(definitions).map(([header, spec]) => {
    const catalog = replacementCatalog[header];
    const informational = catalog.category === 'system';
    const modes = Object.freeze(Object.fromEntries([...automaticModes, 'manual'].map(mode => {
      const configured = spec.modes?.[mode];
      const compilation = configured?.compilation;
      return [mode, Object.freeze({
        active: configured?.active ?? (mode === 'manual' && !informational),
        requiresAdapter: mode === 'adapter',
        scope: configured?.scope ?? (mode === 'manual' ? 'review' : 'operation'),
        compilation: compilation ? Object.freeze({
          status: compilation.status, profiles: Object.freeze([...compilation.profiles])
        }) : notCompiled
      })];
    })));
    return [header, Object.freeze({
      source: Object.freeze({ header, library: spec.library, referenceVersion: spec.version ?? null }),
      native: Object.freeze({ name: catalog.analog, headers: catalog.headers, flprog: '9.8.7' }),
      profiles: Object.freeze(targetCores.filter(profile => catalog.platforms.includes(profile.board))),
      informational, modes, mappings: Object.freeze(spec.mappings), service: spec.service,
      dependencies: Object.freeze({ nativeHeaders: catalog.headers, checks: Object.freeze(spec.dependencies || []),
        unresolved: 'block', attachments: 'preserve' }),
      limits: catalog.limits
    })];
  })));

  function assessRule(rule, profile, { usages = [], directInclude = false, providerVerified = false,
    completeUsage = false, dependenciesVerified = false, hasAttachments = false, attachmentsVerified = false,
    requestedMode } = {},
    compare = root.ino2ubiLibraryApiCompatibility.compare) {
    const header = rule.source.header;
    const supported = rule.profiles.some(target => target.id === profile?.id &&
      target.board === profile.board && target.core === profile.core);
    const matches = usages.filter(use => use.headers.includes(header)).map(use => {
      const member = use.kind === 'class' || use.kind === 'object' ? '$type' : use.symbol;
      const mapping = rule.mappings.find(item => item.owner === use.owner && item.member === member);
      const comparison = supported ? compare(use, profile) : null;
      return { use, mapping, comparison };
    });
    const blockers = [];
    if (!supported) blockers.push('profile-unverified');
    if (rule.informational) blockers.push('information-only');
    if (!directInclude || !providerVerified) blockers.push('source-unverified');
    if (!matches.length || !completeUsage) blockers.push('usage-incomplete');
    if (!dependenciesVerified) blockers.push('dependencies-unverified');
    if (hasAttachments && !(attachmentsVerified === true && rule.dependencies.attachments === 'remove-verified'))
      blockers.push('attachments-present');
    if (matches.some(({ use, comparison }) => !use.confirmed || !comparison || comparison.status === 'unconfirmed'))
      blockers.push('api-unconfirmed');
    if (matches.some(({ comparison }) => comparison?.status === 'absent' || comparison?.status === 'partial'))
      blockers.push('api-unsupported');
    if (matches.some(({ mapping }) => !mapping)) blockers.push('mapping-missing');

    const mode = automaticModes.find(name => {
      const strategy = rule.modes[name];
      return (!requestedMode || requestedMode === name) &&
        strategy.active && strategy.scope === 'library' && strategy.compilation.status === 'passed' &&
        strategy.compilation.profiles.includes(profile?.id) && matches.every(({ mapping, comparison }) =>
          mapping?.mode === name || name === 'adapter' && mapping?.mode === 'direct' && comparison?.status === 'compatible') &&
        matches.every(({ comparison }) => comparison?.status === 'compatible' ||
          name === 'adapter' && comparison?.status === 'adaptation');
    });
    if (!mode) blockers.push('automatic-mode-unverified');
    return { header, rule, matches, automatic: blockers.length === 0, mode: blockers.length ? null : mode,
      manualReview: supported && rule.modes.manual.active, blockers };
  }

  function assess(header, profile, evidence) {
    return Object.hasOwn(rules, header) ? assessRule(rules[header], profile, evidence) :
      { header, automatic: false, blockers: ['no-rule'] };
  }

  root.ino2ubiLibraryReplacementRules = Object.freeze({ rules, assess, assessRule });
})(window);
