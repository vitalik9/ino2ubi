// Реконструкция из UBI/UBL
// Условия и разделы генерации восстановлены в метаданных INO и доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
bool Avail; // in: Avail
bool Pressed; // out: Pressed
String ubi_parameter_15 = "MyButton"; // par: ID Кнопки в HA | description: Уникальный ID кнопки (латиница без пробелов).
String ubi_parameter_16 = "Перезагрузка"; // par: Имя кнопки в HA | description: Имя кнопки в Home Assistant.
String ubi_parameter_17 = "mdi:gesture-tap-button"; // par: Иконка кнопки в HA | description: ID иконки (например, mdi:restart, mdi:gesture-tap-button).
String ubi_parameter_18 = ""; // par: Класс кнопки в HA | description: Device Class кнопки в Home Assistant.
String ubi_parameter_19 = ""; // par: Категория кнопки в HA | description: Раздел в карточке устройства HA: основная панель, настройки (config) или диагностика (diagnostic).
bool ubi_parameter_20 = false; // par: Retain кнопки | description: Указывает MQTT брокеру сохранять последнее сообщение нажатия кнопки.
HAButton btn(ubi_parameter_15);
volatile bool _btnTriggered = false;
bool _btnAvailInit = false;
bool _btnAvailPrev = false;

void onButtonCommand(HAButton* _btnPtr)
{
    _btnTriggered = true;
}

void setup() {
// FLProg · Настройка ButtonHA · Нативное условие UBI · none · см. «Код и условия»
// FLProg · Retain ButtonHA · Включен Retain кнопки · true · см. «Код и условия»
// FLProg · Установка класса ButtonHA · Есть класс кнопки · true · см. «Код и условия»
// FLProg · Категория ButtonHA · Есть категория кнопки · true · см. «Код и условия»
}
void loop() {
if (_btnTriggered) {
    Pressed = true;
    _btnTriggered = false;
} else {
    Pressed = false;
}
bool _btnAvailCurr = Avail;
if (mqtt.isConnected()) {
    if (!_btnAvailInit || _btnAvailCurr != _btnAvailPrev) {
        btn.setAvailability(_btnAvailCurr);
        _btnAvailPrev = _btnAvailCurr;
        _btnAvailInit = true;
    }
}

}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"Есть класс кнопки","scope":"instance","parts":[{"parameter":"ubi_parameter_18","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Есть категория кнопки","scope":"instance","parts":[{"parameter":"ubi_parameter_19","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Включен Retain кнопки","scope":"instance","parts":[{"parameter":"ubi_parameter_20","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true}],"visibility":[],"parameters":{"ubi_parameter_15":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_16":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_17":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_18":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Не задан (обычная)"},{"value":"restart","label":"restart (перезагрузка)"},{"value":"identify","label":"identify (идентификация)"},{"value":"update","label":"update (обновление)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_19":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Основная панель управления"},{"value":"config","label":"config (Настройки)"},{"value":"diagnostic","label":"diagnostic (Диагностика)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_20":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"Сохранять команду (Retain)","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}}},"codeParts":[{"name":"Настройка ButtonHA","section":"setup","position":"stop","scope":"instance","source":"btn.setName(ubi_parameter_16);\nbtn.setIcon(ubi_parameter_17);\nbtn.onCommand(onButtonCommand);\n","conditionType":"none","nativeKey":5696},{"name":"Retain ButtonHA","section":"setup","position":"stop","scope":"instance","source":"btn.setRetain(true);\n","conditionType":"true","condition":"Включен Retain кнопки","nativeKey":5833},{"name":"Установка класса ButtonHA","section":"setup","position":"stop","scope":"instance","source":"btn.setDeviceClass(ubi_parameter_18);\n","conditionType":"true","condition":"Есть класс кнопки","nativeKey":5907},{"name":"Категория ButtonHA","section":"setup","position":"stop","scope":"instance","source":"btn.setEntityCategory(ubi_parameter_19);\n","conditionType":"true","condition":"Есть категория кнопки","nativeKey":6021}],"checksum":"8efbe601"}
