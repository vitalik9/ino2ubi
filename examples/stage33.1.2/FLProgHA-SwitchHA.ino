// Реконструкция из UBI/UBL
// Условия и разделы генерации восстановлены в метаданных INO и доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
bool InitState; // in: InitState
bool Toggle; // in: Toggle
bool Avail; // in: Avail
bool Led; // out: Led
String ubi_parameter_15 = "MyLED"; // par: ID Переключателя в HA | description: Уникальный ID переключателя (латиница без пробелов).
String ubi_parameter_16 = "Лампа на кухне"; // par: Имя переключателя в HA | description: Имя переключателя в Home Assistant (допускается кириллица и пробелы).
String ubi_parameter_17 = "mdi:lightbulb"; // par: Иконка переключателя в HA | description: ID иконки в Home Assistant (например, mdi:lightbulb).
String ubi_parameter_18 = ""; // par: Класс переключателя в HA | description: Device Class в Home Assistant (определяет внешний вид и поведение).
String ubi_parameter_19 = ""; // par: Категория переключателя в HA | description: Раздел в карточке устройства HA: основная панель, настройки (config) или диагностика (diagnostic).
bool ubi_parameter_20 = false; // par: Оптимистичный режим | description: Если включено, HA меняет состояние переключателя сразу при нажатии, не дожидаясь ответа контроллера.
bool ubi_parameter_21 = false; // par: Сохранять состояние (Retain) | description: Указывает MQTT брокеру хранить последнее состояние переключателя.
HASwitch led(ubi_parameter_15);
bool _flag1 = false;
bool _eepromReadDone = false;
bool _haSyncDone = false;
bool _swAvailInit = false;
bool _swAvailPrev = false;

void onSwitchCommand(bool _swVal, HASwitch* _swPtr)
{
    Led = _swVal;
    _swPtr->setState(_swVal);
}

void setup() {
// FLProg · Настройка SwitchHA · Нативное условие UBI · none · см. «Код и условия»
// FLProg · Оптимистичный режим SwitchHA · Включен оптимистичный режим · true · см. «Код и условия»
// FLProg · Retain SwitchHA · Включен Retain переключателя · true · см. «Код и условия»
// FLProg · Класс SwitchHA · Есть класс переключателя · true · см. «Код и условия»
// FLProg · Категория SwitchHA · Есть категория переключателя · true · см. «Код и условия»
}
void loop() {
if (!_eepromReadDone) {
    Led = InitState;
    _eepromReadDone = true;
}
if ((Toggle) && !_flag1) {
    Led = !Led;
    led.setState(Led);
}
_flag1 = (Toggle);
bool _swAvailCurr = Avail;
if (mqtt.isConnected()) {
    if (!_haSyncDone) {
        led.setState(Led);
        _haSyncDone = true;
    }
    if (!_swAvailInit || _swAvailCurr != _swAvailPrev) {
        led.setAvailability(_swAvailCurr);
        _swAvailPrev = _swAvailCurr;
        _swAvailInit = true;
    }
}

}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"Есть класс переключателя","scope":"instance","parts":[{"parameter":"ubi_parameter_18","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Есть категория переключателя","scope":"instance","parts":[{"parameter":"ubi_parameter_19","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Включен оптимистичный режим","scope":"instance","parts":[{"parameter":"ubi_parameter_20","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true},{"name":"Включен Retain переключателя","scope":"instance","parts":[{"parameter":"ubi_parameter_21","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true}],"visibility":[],"parameters":{"ubi_parameter_15":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_16":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_17":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_18":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Не задан (обычный)"},{"value":"outlet","label":"outlet (розетка)"},{"value":"switch","label":"switch (выключатель)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_19":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Основная панель управления"},{"value":"config","label":"config (Настройки)"},{"value":"diagnostic","label":"diagnostic (Диагностика)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_20":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"Оптимистичный режим (Optimistic)","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_21":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"Сохранять состояние на брокере (Retain)","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}}},"codeParts":[{"name":"Настройка SwitchHA","section":"setup","position":"stop","scope":"instance","source":"led.setIcon(ubi_parameter_17);\nled.setName(ubi_parameter_16);\nled.onCommand(onSwitchCommand);\n","conditionType":"none","nativeKey":2310},{"name":"Оптимистичный режим SwitchHA","section":"setup","position":"stop","scope":"instance","source":"led.setOptimistic(true);\n","conditionType":"true","condition":"Включен оптимистичный режим","nativeKey":2447},{"name":"Retain SwitchHA","section":"setup","position":"stop","scope":"instance","source":"led.setRetain(true);\n","conditionType":"true","condition":"Включен Retain переключателя","nativeKey":2521},{"name":"Класс SwitchHA","section":"setup","position":"stop","scope":"instance","source":"led.setDeviceClass(ubi_parameter_18);\n","conditionType":"true","condition":"Есть класс переключателя","nativeKey":2595},{"name":"Категория SwitchHA","section":"setup","position":"stop","scope":"instance","source":"led.setEntityCategory(ubi_parameter_19);\n","conditionType":"true","condition":"Есть категория переключателя","nativeKey":2704}],"checksum":"447dde14"}
