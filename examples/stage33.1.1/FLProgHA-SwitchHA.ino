// Реконструкция из UBI/UBL
// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Настройка SwitchHA» (setup/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Оптимистичный режим SwitchHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Retain SwitchHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Класс SwitchHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Категория SwitchHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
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
