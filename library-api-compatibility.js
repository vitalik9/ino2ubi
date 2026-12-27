/* Public API contracts checked against FLProg 9.8.7. These rules produce information only. */
(function (root) {
  'use strict';
  const labels = Object.freeze({
    compatible: 'Совместимый API',
    adaptation: 'Требуется адаптация API',
    partial: 'Частичная функциональная совместимость',
    absent: 'Родной аналог отсутствует',
    unconfirmed: 'Совместимость не подтверждена'
  });
  const result = (status, native, detail) => ({ status, native, detail });
  const compatible = (native, detail) => result('compatible', native, detail);
  const adapt = (native, detail) => result('adaptation', native, detail);
  const partial = (native, detail) => result('partial', native, detail);
  const absent = detail => result('absent', '', detail);
  const unknown = detail => result('unconfirmed', '', detail);
  const unchecked = unknown('Для этого вызова сопоставление сигнатуры и поведения с публичным API FLProg 9.8.7 не проверено.');
  const mqtt = (status, member, detail) => result(status, 'FLProgNetworkMqttClient::' + member, detail);
  const mqttSession = adapt('FLProgNetworkMqttClient', 'Сервис привязывается через begin(network, route) либо beginExternal(transport). Обмен обслуживается кооперативно через pool().');
  const mqttEvents = mqtt('partial', 'takeEvents()', 'Маска событий опрашивается после pool(). Она не передаёт аргументы исходного callback, такие как sessionPresent, причина или идентификатор подтверждённого пакета.');
  const mqttSecurity = absent('У FLProgNetworkMqttClient нет публичной настройки TLS. Внешний транспорт со своим TLS требует отдельной проверки.');
  const mqttWill = absent('Проверенный MQTT-клиент FLProg формирует CONNECT с Clean Session и без полей Last Will.');
  const mqttCallback = mqtt('adaptation', 'setMessageCallback(void (*)(const char*, const uint8_t*, size_t, bool))',
    'Это callback с темой, неизменяемым payload, длиной и признаком retained. Сигнатура и модель доставки исходного обработчика отличаются.');
  const mqttQos = (use, member) => mqtt(use.qos === 0 || (use.owner === 'PubSubClient' && use.arity === 1) ? 'adaptation' : 'partial',
    member, 'Подписка родного клиента использует QoS 0 и возвращает bool. Учитывайте результат SUBACK и обслуживание pool().');
  const mqttCommon = {
    $type: mqttSession,
    disconnect: mqtt('adaptation', 'disconnect() → void', 'Команда ставит запрос на закрытие в очередь. Закрытие продвигается через pool().'),
    setServer: mqtt('adaptation', 'setBroker(...) и setPort(uint16_t)', 'Хост и порт задаются отдельно вызовами void. Цепочка исходных вызовов через ссылку не переносится.'),
    setKeepAlive: mqtt('adaptation', 'setKeepAlive(uint16_t) → void', 'Интервал задаётся в секундах с обеих сторон. Родной setter не возвращает ссылку на клиент.'),
    subscribe: use => mqttQos(use, 'subscribe(const char*) → bool'),
    unsubscribe: absent('У клиента есть clearSubscriptions() для остановленного сервиса. Проверенный API не предоставляет удаление отдельной подписки.'),
    state: mqtt('partial', 'state() и error() → uint8_t', 'Коды состояния и ошибок отличаются. Сопоставляйте их смысл, а не числовые значения.')
  };
  const asyncMqtt = {
    ...mqttCommon,
    disconnect: mqtt('adaptation', 'disconnect() → void', 'Команда ставит запрос на закрытие в очередь pool(). Параметр принудительного закрытия исходного disconnect(bool) отсутствует.'),
    connected: use => use.arity === 0 ? compatible('FLProgNetworkMqttClient::connected() const → bool',
      'Совпадает контракт чтения флага установленной MQTT-сессии после CONNACK. Для нового клиента всё равно нужны настройка сервиса и pool(). Моменты обновления флага зависят от модели обслуживания.') : unchecked,
    connect: mqtt('adaptation', 'connect() → bool', 'Исходный connect() возвращает void. Родной результат относится к постановке запроса. Готовность сессии проверяется после pool().'),
    publish: use => mqtt(use.qos === 0 && use.arity >= 3 && use.arity <= 5 ? 'adaptation' : 'partial',
      'publish(topic, payload, length, retained) → bool',
      'Родная публикация работает с QoS 0 и иначе принимает аргументы. Она возвращает bool вместо uint16_t и не предоставляет эквивалент dup или message_id.'),
    setWill: mqttWill,
    setSecure: mqttSecurity,
    setCleanSession: partial('FLProgNetworkMqttClient', 'В проверенной реализации Clean Session включён в CONNECT. Вариант с сохранением сессии недоступен через публичный setter.'),
    setCredentials: mqtt('adaptation', 'setCredentials(const char*, const char*) → bool', 'Проверяйте ограничения длины и результат. Исходная версия возвращает ссылку на клиент.'),
    setClientId: mqtt('adaptation', 'setClientId(const char*) → bool', 'Проверяйте ограничения длины и результат. Исходная версия возвращает ссылку на клиент.'),
    onMessage: mqttCallback, onConnect: mqttEvents, onDisconnect: mqttEvents, onPublish: mqttEvents, onSubscribe: mqttEvents
  };
  const pubSub = {
    ...mqttCommon,
    connected: mqtt('partial', 'connected() const → bool', 'Родной вызов читает сохранённое состояние сессии. PubSubClient проверяет состояние транспорта при вызове. Для родного API нужен цикл pool().'),
    connect: use => {
      if (use.arity >= 5) return mqttWill;
      return use.arity === 1 || use.arity === 3 ? mqtt('adaptation', 'connect() → bool',
        'Клиентский ID и учётные данные задаются отдельно. Успешное принятие запроса сервисом отличается от синхронного результата подключения PubSubClient.') : unchecked;
    },
    publish: mqtt('adaptation', 'publish(...) → bool', 'Оба API публикуют QoS 0 и возвращают bool. Родной результат относится к приёму пакета на отправку. Сверьте pool() и лимит пакета.'),
    setCallback: mqttCallback,
    loop: mqtt('adaptation', 'pool() → void', 'Родной сервис продвигается при обслуживании владельца. Результат bool вызова PubSubClient::loop() требует отдельной проверки состояния.'),
    beginPublish: absent('У родного клиента есть ограниченная буфером публикация целого сообщения. Потоковый beginPublish/write/endPublish не предоставлен.'),
    endPublish: absent('Потоковый интерфейс публикации отсутствует в проверенном FLProgNetworkMqttClient.')
  };

  const tcpClient = 'FLProgNetworkTcpClient';
  const tcpServer = 'FLProgNetworkTcpServer';
  const tcpData = partial(tcpClient + '::available()/read()', 'Родной сервис читает доступные байты через опрос. Исходные onData/onPacket доставляют буфер или pbuf в callback с другим временем жизни.');
  const tcpAck = absent('Проверенный публичный TCP-сервис не предоставляет исходный интерфейс подтверждений ACK или передачи владения pbuf.');
  const tcp = {
    AsyncClient: {
      $type: adapt(tcpClient, 'Нужно привязать FLProgNetworkInterface и обслуживать его через pool().'),
      connect: adapt(tcpClient + '::connect(IPAddress или const char*, uint16_t) → uint8_t',
        'Исходный AsyncClient возвращает bool. Родной вызов сообщает код запуска подключения. Завершение проверяется отдельно после pool().'),
      close: adapt(tcpClient + '::stop() → void', 'Закрытие продвигается через pool(). Флаг немедленного close(bool) отсутствует.'),
      connected: partial(tcpClient + '::connected() const → bool', 'Проверка состояния доступна в обеих моделях. У родного сервиса состояние обновляется при обслуживании интерфейса.'),
      write: adapt(tcpClient + '::write(const uint8_t*, size_t) → size_t', 'Заголовок требует буфер байтов. Сверьте длину, частичную запись, флаги исходного AsyncClient и обслуживание.'),
      onConnect: partial(tcpClient + '::connected()', 'Переходы состояния проверяются при опросе. Исходный callback с указателем на AsyncClient не переносится напрямую.'),
      onDisconnect: partial(tcpClient + '::connected()', 'Для события закрытия понадобится отслеживать переход состояния после pool().'),
      onError: partial(tcpClient + '::clientError()/lastNativeError()', 'Родной интерфейс предоставляет состояние ошибки при опросе, а не исходный callback.'),
      onData: tcpData, onPacket: tcpData, onAck: tcpAck, ack: tcpAck, ackLater: tcpAck, ackPacket: tcpAck
    },
    AsyncServer: {
      $type: adapt(tcpServer, 'Сервис требует сетевой интерфейс, порт, маршрут и pool().'),
      begin: adapt(tcpServer + '::begin(network, port, route, maxClients) → bool', 'Родной вызов получает параметры слушателя и возвращает результат регистрации сервиса. Готовность слушателя проверяется отдельно.'),
      onClient: partial(tcpServer + '::takeNewClient() → FLProgNetworkTcpServerClient*', 'Слот принятого соединения забирается после pool(). Callback с AsyncClient* и владение объектом отличаются.')
    }
  };
  const http = 'FLProgNetworkHttpServer';
  const httpSession = adapt(http, 'Сервер привязывается через begin(network, port, route, maxClients) → bool, а слушатель и запросы обслуживаются через pool().');
  const httpCallback = 'Родной обработчик — указатель void (*)(FLProgNetworkHttpServer*). В исходной библиотеке обработчик получает AsyncWebServerRequest* и использует другую модель хранения запроса.';
  const httpUpgrade = absent('Проверенный публичный FLProgNetworkHttpServer не предоставляет API WebSocket или SSE.');
  const httpRules = {
    AsyncWebServer: {
      $type: httpSession, begin: httpSession,
      on: use => result(use.arity > 3 ? 'partial' : 'adaptation',
        http + '::addHandler(uri, callback, method) → bool',
        httpCallback + ' Порядок аргументов и возвращаемое значение отличаются, отдельные обработчики upload/body этим вызовом не передаются.'),
      onNotFound: adapt(http + '::add404Page(callback) → void', httpCallback),
      onFileUpload: absent('В проверенном публичном HTTP-сервере нет аналога отдельного callback загрузки файлов.'),
      onRequestBody: absent('Проверенный публичный HTTP-сервер не предоставляет аналог callback порций тела запроса.')
    },
    AsyncWebServerRequest: {
      $type: partial(http, 'Запрос читается через контекст сервера. Отдельный объект с жизненным циклом AsyncWebServerRequest не предоставляется.'),
      send: use => result(use.numericHttpStatus && use.arity <= 3 ? 'adaptation' : 'partial', http + '::send(int, contentType, body) → bool',
        'Проверенный аналог относится к текстовому ответу. Объекты ответа, файловые и потоковые перегрузки требуют отдельного сопоставления.')
    }
  };

  const ntp = 'FLProgNetworkNtp';
  const ntpLifecycle = adapt(ntp + '::begin(network, route) → bool', 'Вместо внешнего UDP и begin(port) сервис привязывается к интерфейсу. Локальный порт задаётся setLocalPort(), синхронизация продвигается через pool().');
  const ntpTime = partial(ntp + '::localDateTime()', 'Проверяйте часовой пояс и факт синхронизации. getHours()/getMinutes() родного сервиса возвращают uint8_t и относятся к его базовому времени, а localDateTime() применяет правила пояса.');
  const ntpRules = {
    $type: ntpLifecycle, begin: ntpLifecycle,
    forceUpdate: adapt(ntp + '::syncNow() → bool', 'Родной bool означает принятие запроса. Результат синхронизации появляется после pool(), тогда как NTPClient::forceUpdate() ждёт ответ.'),
    update: adapt(ntp + '::pool() → void', 'Периодическое обновление продвигается через обслуживание сети. Успех проверяйте по hasTime(), событиям или состоянию.'),
    getEpochTime: partial(ntp + '::unixTime() → uint32_t', 'Родной метод читает UTC. NTPClient добавляет заданное смещение к epoch и возвращает unsigned long.'),
    isTimeSet: partial(ntp + '::hasTime() const → bool', 'Обе проверки описывают наличие установленного времени. Критерий успешного ответа и цикл обновления различаются.'),
    setTimeOffset: adapt(ntp + '::setTimeZone(int minutes, uint8_t mode) → bool', 'NTPClient принимает секунды и возвращает void. Родной API работает в минутах и применяет смещение к localDateTime().'),
    setUpdateInterval: adapt(ntp + '::setRequestPeriodMs(uint32_t) → void', 'Оба параметра задаются в миллисекундах. Родная служба использует собственный график, поэтому сверяйте период и поведение первого запроса.'),
    setPoolServerName: adapt(ntp + '::setServer(const char*) → void', 'Публичный setter передаёт имя службе с собственным разрешением адреса и опросом.'),
    getDay: adapt(ntp + '::localDateTime().weekDay', 'Обе операции дают день недели с воскресеньем 0 при согласованном часовом поясе. FLProgNetworkNtp::getDay() означает день месяца.'),
    getHours: ntpTime, getMinutes: ntpTime, getSeconds: ntpTime,
    getFormattedTime: partial(ntp + '::localDateTime()', 'Часы, минуты и секунды доступны в структуре. Форматирование результата String и выбранный часовой пояс требуют отдельной обработки.')
  };

  const ethernet = {
    EthernetClass: {
      $type: adapt('FLProgWiznetInterface / RT_HW_ETH', 'Глобальный Ethernet сменяется экземпляром интерфейса. Проверьте Wiznet, шину, CS и сетевой профиль.'),
      init: adapt('FLProgWiznetInterface(int pinCs, uint8_t bus)', 'Выбор CS относится к конкретному интерфейсу и шине вместо настройки глобального объекта Ethernet.'),
      begin: adapt('FLProgWiznetInterface::begin(...) → uint8_t', 'Родной интерфейс хранит сетевые параметры отдельно. Запуск и DHCP продвигаются через pool(). Возвращаемое значение не равно синхронному результату Ethernet.begin(mac).'),
      maintain: adapt('FLProgNetworkInterface::pool() → uint8_t', 'Родной цикл обслуживает сетевой интерфейс и сервисы. Коды исходного Ethernet.maintain() о продлении аренды не переносятся.'),
      localIP: partial('FLProgNetworkInterface::localIP() const → IPAddress', 'Операция чтения адреса сохраняется для выбранного экземпляра. DHCP и готовность интерфейса зависят от pool().')
    },
    EthernetClient: {
      $type: adapt('FLProgEthernetClient', 'Сетевой клиент привязан к родному интерфейсу и обслуживается вместе с ним.'),
      connect: adapt('FLProgEthernetClient::connect(IPAddress или const char*, uint16_t) → int', 'Несмотря на схожую сигнатуру, родной connect оборачивает запуск состояния FLProgNetworkTcpClient. Проверяйте connected() после обслуживания.')
    },
    EthernetServer: {
      $type: adapt('FLProgEthernetServer', 'Родной интерфейс управляет слотами клиентов. available() этой обёртки возвращает int.'),
      available: adapt(tcpServer + '::availableClient() → FLProgNetworkTcpServerClient*', 'Доступный клиент представлен указателем на внутренний слот, вместо значения EthernetClient.')
    },
    EthernetUDP: {
      $type: adapt('FLProgUdpClient', 'Порты и операции пакетов имеют родную обёртку, работающую с интерфейсом FLProg.'),
      begin: adapt('FLProgUdpClient::begin(uint16_t) → uint8_t', 'Сверьте привязку к интерфейсу и коды открытия порта.')
    }
  };

  const eepromName = 'FLProgInternalEEPROM';
  const typedStorage = {
    Bool: ['Boolean', 'Boolean'], Char: ['SignedByte', 'SignedByte'], UChar: ['Byte', 'Byte'],
    Short: ['Integer', 'Integer'], UShort: ['IUnsignednteger', 'UnsignedInteger'],
    Int: ['Long', 'Long'], Long: ['Long', 'Long'], UInt: ['UnsignedLong', 'UnsignedLong'],
    ULong: ['UnsignedLong', 'UnsignedLong'], Float: ['Float', 'Float'],
    String: ['String', 'String'], Bytes: ['ByteArray', 'ByteArray']
  };
  function preferences(use) {
    if (use.kind !== 'method' || use.symbol === 'begin')
      return partial(eepromName + '(uint16_t size, uint8_t initByte) и begin() → void',
        'Нужна схема адресов и отдельный перенос NVS. Родной EEPROM использует адреса и отложенную запись через pool().');
    if (/^(?:remove|clear|isKey|getType|freeEntries|getBytesLength|end)$|^(?:get|put)(?:Double|ULong64|Long64)$/.test(use.symbol))
      return absent('У проверенного адресного EEPROM нет операции с таким контрактом NVS, типом или метаданными ключа.');
    const field = /^(get|put)(.+)$/.exec(use.symbol);
    if (!field || !Object.hasOwn(typedStorage, field[2])) return unchecked;
    const writing = field[1] === 'put';
    const method = (writing ? 'save' : 'read') + typedStorage[field[2]][writing ? 1 : 0];
    const notes = writing ? 'save возвращает void и ставит запись в очередь pool(), тогда как put возвращает число записанных байтов.' :
      'Чтение идёт из RAM-буфера по адресу. Семантика отсутствующего ключа, типа и значения по умолчанию отличается.';
    let bufferDetail = '';
    if (use.symbol === 'getString') bufferDetail = use.arity === 3 ?
      ' Исходная буферная перегрузка возвращает size_t, родной readString — String.' :
      ' Родной readString возвращает String для явно заданной длины поля.';
    if (use.symbol === 'getBytes') bufferDetail = ' Исходный getBytes возвращает size_t, родной readByteArray возвращает void.';
    if (use.symbol === 'putString' || use.symbol === 'putBytes')
      bufferDetail = ' Длина поля задаётся явно в схеме адресов.';
    return partial(eepromName + '::' + method, notes + bufferDetail);
  }

  function arduino(use, board) {
    const symbol = use.symbol;
    if (symbol === 'pinMode') return adapt('FlprogDiscreteInputPin / FlprogDiscreteOutputPin',
      'Режим и инверсия входят в конфигурацию экземпляра пина. Константы Arduino не подставляются как режимы обёртки.');
    if (symbol === 'digitalRead') return adapt('FlprogDiscreteInputPin::digitalRead() → bool',
      'Пин передаётся конструктору. Результат bool зависит от настроек режима и инверсии.');
    if (symbol === 'digitalWrite') return adapt('FlprogDiscreteOutputPin::digitalWrite(bool) → void',
      'Пин и режим задаются объектом. Значение уровня передаётся как bool, инверсия может быть включена в объекте.');
    if (symbol === 'analogRead') return partial('FlprogAnalogInputPin::analogRead() → uint16_t',
      'Родной метод возвращает нормализованное значение RT_HW. Сверьте шкалу и исходное разрешение ADC.');
    if (symbol === 'analogWrite' || symbol === 'ledcWrite') return partial('FlprogShimOutputPin::analogWrite(uint16_t) → void',
      'Экземпляр владеет пином и настройкой PWM. Шкала duty, канал и частота зависят от аппаратной реализации и требуют сверки.');
    if (['timerBegin', 'timerAttachInterrupt', 'timerAlarmWrite', 'timer1_attachInterrupt', 'timer1_write'].includes(symbol))
      return partial('initFlprogSystemTimer(void (*)()) / setFlprogSystemTimerTickPeriod(uint32_t)',
        'FLProg обслуживает один периодический таймер на ' + board + '. Период в микросекундах, исходный объект таймера, тики и режимы тревоги не переносятся напрямую.');
    if (symbol === 'delay' || symbol === 'delayMicroseconds') return partial(
      symbol === 'delay' ? 'flprog::isTimer(uint32_t, uint32_t) → bool' : 'flprog::isTimerMicros(uint32_t, uint32_t) → bool',
      'Родной метод проверяет истечение интервала без блокировки. Потребуется изменить структуру вызывающего кода.');
    return unchecked;
  }

  const byHeader = {
    'AsyncMqttClient.h': use => use.owner === 'AsyncMqttClient' ? asyncMqtt :
      { $type: partial('FLProgNetworkMqttMessageCallback / takeEvents()', 'Родные данные события отличаются по составу и типам.') },
    'PubSubClient.h': () => pubSub,
    'AsyncTCP.h': use => tcp[use.owner],
    'ESPAsyncTCP.h': use => tcp[use.owner],
    'ESPAsyncWebServer.h': use => /^Async(?:WebSocket|EventSource)(?:Client)?$/.test(use.owner || '') ?
      { $type: httpUpgrade, [use.symbol]: httpUpgrade } : httpRules[use.owner],
    'NTPClient.h': () => ntpRules,
    'Ethernet.h': use => ethernet[use.owner]
  };

  function compare(use, profile) {
    if (profile.experimental) return unknown('Совместимость API библиотеки с выбранным профилем не подтверждена. Сверьте сигнатуру и поведение библиотеки.');
    if (!use.confirmed || use.headers.length !== 1)
      return unknown('Сначала сверьте тип объекта, объявление и фактически подключённую библиотеку.');
    const [header] = use.headers;
    const entry = root.ino2ubiLibraryAudit.replacementCatalog[header];
    if (!entry || !entry.platforms.includes(profile.board)) return unchecked;
    if (header === 'Preferences.h') return preferences(use);
    if (header === 'Arduino.h') return arduino(use, profile.board);
    if (header === 'math.h') return /^(?:sin|cos|sqrt|pow|fabs)[fl]?$/.test(use.symbol) ?
      absent('В проверенных публичных математических API FLProg/RT_HW эквивалент не найден. Сохраните стандартный math.h.') :
      unknown('Для этой операции родной математический API не подтверждён. Сохраните стандартный math.h.');
    const rules = byHeader[header]?.(use);
    const key = use.kind === 'class' || use.kind === 'object' ? '$type' : use.symbol;
    const match = rules && Object.hasOwn(rules, key) ? rules[key] : unchecked;
    return typeof match === 'function' ? match(use) : match;
  }

  root.ino2ubiLibraryApiCompatibility = Object.freeze({ compare, labels });
})(window);
