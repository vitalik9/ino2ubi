// Реконструкция из UBI/UBL
// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Настройка SensorTextHA» (setup/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Force Update SensorTextHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Категория SensorTextHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Таймаут SensorTextHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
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
