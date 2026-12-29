// Реконструкция из UBI/UBL
// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Настройка ButtonHA» (setup/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Retain ButtonHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Установка класса ButtonHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Категория ButtonHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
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
