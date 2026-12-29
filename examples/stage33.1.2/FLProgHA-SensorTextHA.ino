// Реконструкция из UBI/UBL
// Условия и разделы генерации восстановлены в метаданных INO и доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
String Value; // in: Value
bool Send; // in: Send
bool Avail; // in: Avail
String ubi_parameter_15 = "MyTextSensor"; // par: ID Текстового сенсора в HA | description: Уникальный ID текстового сенсора (латиница без пробелов).
String ubi_parameter_16 = "Статус системы"; // par: Имя текстового сенсора в HA | description: Имя сенсора в Home Assistant.
String ubi_parameter_17 = "mdi:information-outline"; // par: Иконка текстового сенсора в HA | description: ID иконки (например, mdi:information-outline).
String ubi_parameter_18 = ""; // par: Категория текстового сенсора в HA | description: Раздел в карточке устройства HA: основная панель, настройки (config) или диагностика (diagnostic).
int ubi_parameter_19 = 0; // par: Таймаут текстового сенсора (сек) | description: Время устаревания состояния в секундах (0 — отключено).
bool ubi_parameter_20 = false; // par: Принудительное обновление (текстовый) | description: Записывать значение в историю HA даже если строка не изменилась (Force Update).
HASensor txtSensor(ubi_parameter_15);
String _txtLastVal = "";
bool _txtSentOnce = false;
bool _txtSendPrev = false;
bool _txtAvailInit = false;
bool _txtAvailPrev = false;

void setup() {
// FLProg · Настройка SensorTextHA · Нативное условие UBI · none · см. «Код и условия»
// FLProg · Force Update SensorTextHA · Включен Force Update (текстовый) · true · см. «Код и условия»
// FLProg · Категория SensorTextHA · Есть категория текстового сенсора · true · см. «Код и условия»
// FLProg · Таймаут SensorTextHA · Есть таймаут текстового сенсора · true · см. «Код и условия»
}
void loop() {
String _txtVal = Value;
bool _txtSend = Send;
bool _txtAvailCurr = Avail;
if (mqtt.isConnected()) {
    if (!_txtAvailInit || _txtAvailCurr != _txtAvailPrev) {
        txtSensor.setAvailability(_txtAvailCurr);
        _txtAvailPrev = _txtAvailCurr;
        _txtAvailInit = true;
    }
    if (_txtAvailCurr) {
        if (!_txtSentOnce || _txtVal != _txtLastVal || (_txtSend && !_txtSendPrev)) {
            if (txtSensor.setValue(_txtVal.c_str())) {
                _txtLastVal = _txtVal;
                _txtSentOnce = true;
            }
        }
    }
}
_txtSendPrev = _txtSend;

}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"Есть категория текстового сенсора","scope":"instance","parts":[{"parameter":"ubi_parameter_18","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Есть таймаут текстового сенсора","scope":"instance","parts":[{"parameter":"ubi_parameter_19","operator":">","value":"0","not":false,"nativeValueType":"IntegerDataType"}],"fromIno":true},{"name":"Включен Force Update (текстовый)","scope":"instance","parts":[{"parameter":"ubi_parameter_20","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true}],"visibility":[],"parameters":{"ubi_parameter_15":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_16":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_17":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_18":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Основная панель управления"},{"value":"config","label":"config (Настройки)"},{"value":"diagnostic","label":"diagnostic (Диагностика)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_19":{"type":"int","fields":{"scope":"instance","species":"input","minimumValue":"0","maximumValue":"32767","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_20":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"Принудительное обновление (Force Update)","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}}},"codeParts":[{"name":"Настройка SensorTextHA","section":"setup","position":"stop","scope":"instance","source":"txtSensor.setName(ubi_parameter_16);\ntxtSensor.setIcon(ubi_parameter_17);\n","conditionType":"none","nativeKey":9027},{"name":"Force Update SensorTextHA","section":"setup","position":"stop","scope":"instance","source":"txtSensor.setForceUpdate(true);\n","conditionType":"true","condition":"Включен Force Update (текстовый)","nativeKey":9136},{"name":"Категория SensorTextHA","section":"setup","position":"stop","scope":"instance","source":"txtSensor.setEntityCategory(ubi_parameter_18);\n","conditionType":"true","condition":"Есть категория текстового сенсора","nativeKey":9210},{"name":"Таймаут SensorTextHA","section":"setup","position":"stop","scope":"instance","source":"txtSensor.setExpireAfter((uint16_t)ubi_parameter_19);\n","conditionType":"true","condition":"Есть таймаут текстового сенсора","nativeKey":9319}],"checksum":"d7a07184"}
