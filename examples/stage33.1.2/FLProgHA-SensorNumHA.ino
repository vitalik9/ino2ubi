// Реконструкция из UBI/UBL
// Условия и разделы генерации восстановлены в метаданных INO и доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
float Value; // in: Value
bool ForceSend; // in: Send
bool Avail; // in: Avail
String ubi_parameter_15 = "MyNumSensor"; // par: ID Числового сенсора в HA | description: Уникальный ID сенсора (латиница без пробелов).
String ubi_parameter_16 = "Температура"; // par: Имя числового сенсора в HA | description: Имя сенсора в Home Assistant.
String ubi_parameter_17 = "HABaseDeviceType::PrecisionP1"; // par: Точность числа | description: Количество знаков после запятой в Home Assistant.
String ubi_parameter_18 = "°C"; // par: Единица измерения | description: Например: °C, %, В, Вт, гПа.
String ubi_parameter_19 = "temperature"; // par: Класс числового сенсора в HA | description: Device Class сенсора в Home Assistant.
String ubi_parameter_20 = "measurement"; // par: State Class сенсора в HA | description: Класс статистики для долгосрочных графиков HA.
String ubi_parameter_21 = ""; // par: Категория числового сенсора в HA | description: Раздел в карточке устройства HA: основная панель, настройки (config) или диагностика (diagnostic).
String ubi_parameter_22 = "mdi:thermometer"; // par: Иконка числового сенсора в HA | description: ID иконки (например, mdi:thermometer).
long ubi_parameter_23 = 1000; // par: Мин. интервал отправки (мс) | description: Защита от спама в MQTT при частом изменении сигнала (0 — без задержки).
float ubi_parameter_24 = 0; // par: Гистерезис отправки (дельта) | description: Минимальное изменение значения для автоматической отправки (0 — отправлять любое изменение).
bool ubi_parameter_25 = false; // par: Принудительное обновление (числовой) | description: Записывать показания в историю HA даже если значение не изменилось (Force Update).
HASensorNumber numSensor(ubi_parameter_15, ubi_parameter_17);
unsigned long _numLastMs = 0;
bool _numForcePrev = false;
float _numLastSentVal = 0.0f;
bool _numInitSent = false;
bool _numAvailInit = false;
bool _numAvailPrev = false;

void setup() {
// FLProg · Базовая настройка SensorNumHA · Нативное условие UBI · none · см. «Код и условия»
// FLProg · Force Update SensorNumHA · Включен Force Update (числовой) · true · см. «Код и условия»
// FLProg · Единица измерения SensorNumHA · Есть единица измерения · true · см. «Код и условия»
// FLProg · Класс SensorNumHA · Есть класс числового сенсора · true · см. «Код и условия»
// FLProg · State Class SensorNumHA · Есть State Class · true · см. «Код и условия»
// FLProg · Категория SensorNumHA · Есть категория числового сенсора · true · см. «Код и условия»
}
void loop() {
float _numVal = Value;
bool _numForce = ForceSend;
bool _numAvailCurr = Avail;
float _numDelta = (float)ubi_parameter_24;
if (mqtt.isConnected()) {
    if (!_numAvailInit || _numAvailCurr != _numAvailPrev) {
        numSensor.setAvailability(_numAvailCurr);
        _numAvailPrev = _numAvailCurr;
        _numAvailInit = true;
    }
    if (_numAvailCurr) {
        if ((_numForce && !_numForcePrev) || !_numInitSent) {
            if (numSensor.setValue(_numVal, true)) {
                _numLastSentVal = _numVal;
                _numLastMs = millis();
                _numInitSent = true;
            }
        } else if (millis() - _numLastMs >= (unsigned long)ubi_parameter_23) {
            if (_numDelta <= 0.0f || fabs(_numVal - _numLastSentVal) >= _numDelta) {
                if (numSensor.setValue(_numVal, false)) {
                    _numLastSentVal = _numVal;
                    _numLastMs = millis();
                }
            }
        }
    }
}
_numForcePrev = _numForce;

}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"Есть единица измерения","scope":"instance","parts":[{"parameter":"ubi_parameter_18","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Есть класс числового сенсора","scope":"instance","parts":[{"parameter":"ubi_parameter_19","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Есть State Class","scope":"instance","parts":[{"parameter":"ubi_parameter_20","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Есть категория числового сенсора","scope":"instance","parts":[{"parameter":"ubi_parameter_21","operator":"!=","value":"","not":false,"nativeValueType":"StringDataType"}],"fromIno":true},{"name":"Включен Force Update (числовой)","scope":"instance","parts":[{"parameter":"ubi_parameter_25","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true}],"visibility":[],"parameters":{"ubi_parameter_15":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_16":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_17":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"HABaseDeviceType::PrecisionP0","label":"Целое (0 знаков)"},{"value":"HABaseDeviceType::PrecisionP1","label":"0.1 (1 знак)"},{"value":"HABaseDeviceType::PrecisionP2","label":"0.01 (2 знака)"},{"value":"HABaseDeviceType::PrecisionP3","label":"0.001 (3 знака)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":true}},"ubi_parameter_18":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_19":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Не задан"},{"value":"temperature","label":"temperature (температура)"},{"value":"humidity","label":"humidity (влажность)"},{"value":"pressure","label":"pressure (давление)"},{"value":"voltage","label":"voltage (напряжение)"},{"value":"current","label":"current (ток)"},{"value":"power","label":"power (мощность)"},{"value":"energy","label":"energy (энергия)"},{"value":"illuminance","label":"illuminance (освещённость)"},{"value":"battery","label":"battery (батарея)"},{"value":"signal_strength","label":"signal_strength (сигнал Wi-Fi)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_20":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Не задан"},{"value":"measurement","label":"measurement (текущее измерение)"},{"value":"total","label":"total (накопительный итог)"},{"value":"total_increasing","label":"total_increasing (растущий итог)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_21":{"type":"String","fields":{"scope":"instance","species":"select","choices":[{"value":"","label":"Основная панель управления"},{"value":"config","label":"config (Настройки)"},{"value":"diagnostic","label":"diagnostic (Диагностика)"}],"folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_22":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_23":{"type":"long","fields":{"scope":"instance","species":"input","minimumValue":"0","maximumValue":"3600000","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_24":{"type":"float","fields":{"scope":"instance","species":"input","minimumValue":"0","maximumValue":"1000000","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}},"ubi_parameter_25":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"Принудительное обновление (Force Update)","folder":[],"descriptionFormat":"text","isInsertWithoutBrackets":false}}},"codeParts":[{"name":"Базовая настройка SensorNumHA","section":"setup","position":"stop","scope":"instance","source":"numSensor.setName(ubi_parameter_16);\nnumSensor.setIcon(ubi_parameter_22);\n","conditionType":"none","nativeKey":7096},{"name":"Force Update SensorNumHA","section":"setup","position":"stop","scope":"instance","source":"numSensor.setForceUpdate(true);\n","conditionType":"true","condition":"Включен Force Update (числовой)","nativeKey":7205},{"name":"Единица измерения SensorNumHA","section":"setup","position":"stop","scope":"instance","source":"numSensor.setUnitOfMeasurement(ubi_parameter_18);\n","conditionType":"true","condition":"Есть единица измерения","nativeKey":7279},{"name":"Класс SensorNumHA","section":"setup","position":"stop","scope":"instance","source":"numSensor.setDeviceClass(ubi_parameter_19);\n","conditionType":"true","condition":"Есть класс числового сенсора","nativeKey":7362},{"name":"State Class SensorNumHA","section":"setup","position":"stop","scope":"instance","source":"numSensor.setStateClass(ubi_parameter_20);\n","conditionType":"true","condition":"Есть State Class","nativeKey":7511},{"name":"Категория SensorNumHA","section":"setup","position":"stop","scope":"instance","source":"numSensor.setEntityCategory(ubi_parameter_21);\n","conditionType":"true","condition":"Есть категория числового сенсора","nativeKey":7625}],"checksum":"f8f77200"}
