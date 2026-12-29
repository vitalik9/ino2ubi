// Реконструкция INO по выбранным нативным условиям FLProg
#include "ArduinoHA.h"
String ubi_parameter_1 = "Мой девайс"; // par: Имя девайса | description: Имя устройства в Home Assistant (допускается кириллица и пробелы).
String ubi_parameter_2 = "ABC-123"; // par: Модель | description: Название модели устройства (допускается кириллица и пробелы).
String ubi_parameter_3 = "FLProg"; // par: Компания | description: Производитель устройства (допускается кириллица и пробелы).
String ubi_parameter_4 = "1.0.0"; // par: Версия прошивки | description: Версия ПО устройства в карточке Home Assistant.
String ubi_parameter_5 = "MyDevice"; // par: Mqtt ID девайса | description: Уникальный идентификатор устройства (латиница без пробелов). Если менее 3 символов — используется MAC адрес.
String ubi_parameter_6 = "192.168.1.100"; // par: Mqtt IP брокера | description: IP адрес или имя хоста MQTT сервера (Mosquitto).
long ubi_parameter_7 = 1883; // par: Mqtt Порт брокера | description: TCP-порт MQTT брокера Mosquitto (1883 — стандартный, используется вызов без порта; другое значение — с указанием порта).
String ubi_parameter_8 = "username"; // par: Mqtt Login брокера | description: Логин для входа на MQTT брокер (Mosquitto).
String ubi_parameter_9 = "password"; // par: Mqtt Password брокера | description: Пароль для входа на MQTT брокер (Mosquitto).
String ubi_parameter_10 = "homeassistant"; // par: Mqtt prefix discovery topic | description: Префикс топика автообнаружения Home Assistant (оставьте homeassistant, если сомневаетесь).
String ubi_parameter_11 = "aha"; // par: Mqtt prefix data topic | description: Префикс топиков данных ArduinoHA (оставьте aha, если сомневаетесь).
int ubi_parameter_12 = 15; // par: Интервал Keep-Alive (сек) | description: Период проверки связи с MQTT брокером в секундах (15 — стандартный).
bool ubi_parameter_13 = true; // par: Расширенные Unique ID | description: Добавлять ID устройства к ID каждой сущности (рекомендуется для избежания конфликтов в HA).
String ubi_parameter_14 = ""; // par: URL настроек устройства | description: Ссылка на веб-интерфейс в карточке HA (оставьте пустым для автоподстановки http://<IP>, или укажите свой URL / 'none' для отключения).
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

#ifdef ESP32
  #include <WiFi.h>
#elif defined(ESP8266)
  #include <ESP8266WiFi.h>
#else
  #error "Ошибка: блок ArduinoHA поддерживает контроллеры ESP8266, ESP32, ESP32-S2, ESP32-S3, ESP32-C2, ESP32-C6!"
#endif

WiFiClient client;
HADevice device;
HAMqtt mqtt(client, device);
String myDeviceID = ubi_parameter_5;
char configUrl[64];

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
if (myDeviceID.length() < 3) {
    device.setUniqueId(FLPROG_WIFI_INTERFACE1.mac(), 6);
} else {
    device.setUniqueId((const uint8_t*)myDeviceID.c_str(), myDeviceID.length());
}
device.setName(ubi_parameter_1);
device.setSoftwareVersion(ubi_parameter_4);
device.setManufacturer(ubi_parameter_3);
device.setModel(ubi_parameter_2);

IPAddress ip = FLPROG_WIFI_INTERFACE1.localIP();
snprintf(configUrl, sizeof(configUrl), "http://%d.%d.%d.%d", ip[0], ip[1], ip[2], ip[3]);
device.setConfigurationUrl(configUrl);

device.enableSharedAvailability();
device.enableLastWill();

device.enableExtendedUniqueIds();

mqtt.setDiscoveryPrefix(ubi_parameter_10);
mqtt.setDataPrefix(ubi_parameter_11);

mqtt.begin(ubi_parameter_6, ubi_parameter_8, ubi_parameter_9);

led.setIcon(ubi_parameter_17);
led.setName(ubi_parameter_16);
led.onCommand(onSwitchCommand);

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

mqtt.loop();

}