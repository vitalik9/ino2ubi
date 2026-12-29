// Реконструкция из UBI/UBL
// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Базовая настройка BinarySensorHA» (setup/stop) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Установка класса BinarySensorHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Категория BinarySensorHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «Установка таймаута BinarySensorHA» (setup/stop, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Общий код контейнера сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Параметры или условия общего контейнера требуют нативного контекста.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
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
