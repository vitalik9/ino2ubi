// Реконструкция из UBI/UBL
// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Базовая настройка SensorNumHA» (setup/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Force Update SensorNumHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Единица измерения SensorNumHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Класс SensorNumHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «State Class SensorNumHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Категория SensorNumHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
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
