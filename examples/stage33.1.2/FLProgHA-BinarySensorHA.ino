// Реконструкция из UBI/UBL
// Условия и разделы генерации восстановлены в метаданных INO и доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
bool State; // in: State
bool Avail; // in: Avail
bool DelayedState; // out: DelayedState
String ubi_parameter_15 = "MyBinarySensor"; // par: ID Бинарного датчика в HA | description: Уникальный ID датчика (латиница без пробелов).
String ubi_parameter_16 = "Датчик движения"; // par: Имя бинарного датчика в HA | description: Имя датчика в Home Assistant.
String ubi_parameter_17 = "mdi:motion-sensor"; // par: Иконка бинарного датчика в HA | description: ID иконки (например, mdi:door, mdi:motion-sensor).
String ubi_parameter_18 = ""; // par: Класс бинарного датчика в HA | description: Device Class в Home Assistant.
String ubi_parameter_19 = ""; // par: Категория бинарного датчика в HA | description: Раздел в карточке устройства HA: основная панель, настройки (config) или диагностика (diagnostic).
int ubi_parameter_20 = 0; // par: Таймаут устаревания (сек) | description: Время в секундах, после которого состояние устаревает (0 — отключено).
int ubi_parameter_21 = 0; // par: Задержка выключения (сек) | description: Задержка сброса в состояние Выкл (Off Delay) в секундах (0 — отключено). Удобно для датчиков движения.
HABinarySensor binSensor(ubi_parameter_15);
bool _binInit = false;
bool _binLastState = false;
unsigned long _binOffTimer = 0;
bool _binOffPending = false;
bool _binAvailInit = false;
bool _binAvailPrev = false;

void setup() {
// FLProg · Базовая настройка BinarySensorHA · Нативное условие UBI · none · см. «Код и условия»
// FLProg · Установка класса BinarySensorHA · Есть класс бинарного датчика · true · см. «Код и условия»
// FLProg · Категория BinarySensorHA · Есть категория бинарного датчика · true · см. «Код и условия»
// FLProg · Установка таймаута BinarySensorHA · Есть таймаут бинарного датчика · true · см. «Код и условия»
}
void loop() {
bool _binRaw = State;
bool _binTarget = _binRaw;
unsigned long _binDelayMs = (unsigned long)ubi_parameter_21 * 1000UL;
if (_binDelayMs > 0) {
    if (_binRaw) {
        _binOffPending = false;
        _binTarget = true;
    } else if (_binLastState) {
        if (!_binOffPending) {
            _binOffTimer = millis();
            _binOffPending = true;
        }
        if (millis() - _binOffTimer >= _binDelayMs) {
            _binTarget = false;
            _binOffPending = false;
        } else {
            _binTarget = true;
        }
    }
}
DelayedState = _binTarget;
bool _binAvailCurr = Avail;
if (mqtt.isConnected()) {
    if (!_binInit || _binTarget != _binLastState) {
        binSensor.setState(_binTarget);
        _binLastState = _binTarget;
        _binInit = true;
    }
    if (!_binAvailInit || _binAvailCurr != _binAvailPrev) {
        binSensor.setAvailability(_binAvailCurr);
        _binAvailPrev = _binAvailCurr;
        _binAvailInit = true;
    }
}

}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"Есть класс бинарного датчика","scope":"instance","parts":[{"parameter":"ubi_parameter_18","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Есть категория бинарного датчика","scope":"instance","parts":[{"parameter":"ubi_parameter_19","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Есть таймаут бинарного датчика","scope":"instance","parts":[{"parameter":"ubi_parameter_20","operator":">","value":"0","not":false,"nativeValueType":"IntegerDataType"}],"fromIno":true}],"visibility":[],"parameters":{"ubi_parameter_15":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_16":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_17":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_18":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Не задан (обычный)"},{"value":"motion","label":"motion (движение)"},{"value":"door","label":"door (дверь)"},{"value":"window","label":"window (окно)"},{"value":"opening","label":"opening (открытие)"},{"value":"occupancy","label":"occupancy (присутствие)"},{"value":"moisture","label":"moisture (протечка)"},{"value":"smoke","label":"smoke (дым)"},{"value":"gas","label":"gas (газ)"},{"value":"connectivity","label":"connectivity (связь)"},{"value":"problem","label":"problem (проблема)"},{"value":"power","label":"power (питание)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_19":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Основная панель управления"},{"value":"config","label":"config (Настройки)"},{"value":"diagnostic","label":"diagnostic (Диагностика)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_20":{"type":"int","fields":{"scope":"instance","species":"input","minimumValue":"0","maximumValue":"32767","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_21":{"type":"int","fields":{"scope":"instance","species":"input","minimumValue":"0","maximumValue":"32767","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}}},"codeParts":[{"name":"Базовая настройка BinarySensorHA","section":"setup","position":"stop","scope":"instance","source":"binSensor.setName(ubi_parameter_16);\nbinSensor.setIcon(ubi_parameter_17);\n","conditionType":"none","nativeKey":3986},{"name":"Установка класса BinarySensorHA","section":"setup","position":"stop","scope":"instance","source":"binSensor.setDeviceClass(ubi_parameter_18);\n","conditionType":"true","condition":"Есть класс бинарного датчика","nativeKey":4095},{"name":"Категория BinarySensorHA","section":"setup","position":"stop","scope":"instance","source":"binSensor.setEntityCategory(ubi_parameter_19);\n","conditionType":"true","condition":"Есть категория бинарного датчика","nativeKey":4249},{"name":"Установка таймаута BinarySensorHA","section":"setup","position":"stop","scope":"instance","source":"binSensor.setExpireAfter((uint16_t)ubi_parameter_20);\n","conditionType":"true","condition":"Есть таймаут бинарного датчика","nativeKey":4358}],"checksum":"064d7cd6"}
