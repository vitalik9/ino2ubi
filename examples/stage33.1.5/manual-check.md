# INO2UBI 2.25 — ручная проверка Professional во FLProg

Комплект `Professional-13-manual.zip` содержит 13 уже созданных на этапе 33.1.4 UBI в каталоге `Professional/`. Они упакованы с исходными байтами. Два ранее созданных общих контейнера находятся в `Shared/`. Файлы оригиналов остаются в examples. SHA-256 и соответствие исходных файлов указаны в manual-manifest.json.

**Известный FAIL LCD.** Новый LCD.ubi передаёт Arduino String в функцию с аргументом const char*. Этот отказ компиляции подтвердился на обеих целевых платформах. Оригинал компилируется при подстановке нативного строкового параметра. LCD.ubi включён для воспроизведения и сравнения, исправление выделено в отдельный подэтап.

## Матрица

ESP32 — Arduino Core 2.0.17, ESP8266 — Core 3.1.2. Для образцов с условными ветвями проверять обе платформы. В колонке «Новый UBI» указано имя внутри Professional/.

| Блок | Платформа | Оригинал в examples | Новый UBI | Параметры, видимость и проверяемый алгоритм |
| --- | --- | --- | --- | --- |
| LCD Custom Char InToJon | ESP32 / ESP8266 | LCD_Custom_Char_InToJon_v1.2.ubi | LCD.ubi | Существующий LCD HD44780/RT_HW, LCD_ID=1, Char_ID=0 и 7, Char_Bits — 8 строк по 5 бит. Use_Reload=false/true, отсутствие/появление Reload. Сравнить Char и повторную загрузку символа. Начать с компиляции (известный FAIL нового блока). |
| SendNOW | ESP32 / ESP8266 | ESP-NOW_v1.3_(Code_-_Professional).ubi | ESP-NOW-SendNOW.ubi | MAC, ID=1, EDGE/CHANGE/BOTH, SND только по условию, восемь типов bool/byte/char/int/long/ulong/float/string, видимость одного IN, DN/OK, повторы. Проверить общий канал Wi-Fi, AP и LMK для допустимой адресной передачи. |
| RecNOW | ESP32 / ESP8266 | ESP-NOW_v1.3_(Code_-_Professional).ubi | ESP-NOW-RecNOW.ubi | ID=1, фильтр MAC и дубликатов false/true, восемь типов — ровно один выход OUT; NEW. Online/таймаут, MAC/RSSI/ID и MY_MAC по соответствующим условиям. В паре использовать общий ESP-NOW-shared.ubi. |
| in_8266 | ESP8266 | FastPinMode_8266_v2.1_(Code_-_Professional).ubi | FastPinMode-in_8266.ubi | Назначить физический цифровой вход, например D2 с доступным GPIO4. Подтяжка 0/1, антидребезг 10 мс и другое допустимое значение. Проверить x как выражение чтения, hasVariable=false, без отдельного сохранённого выходного значения. |
| Out_8266 | ESP8266 | FastPinMode_8266_v2.1_(Code_-_Professional).ubi | FastPinMode-Out_8266.ubi | Назначить физический цифровой выход, допустимые режимы 0/1/2. Сравнить x=false/true, работу на двух разных назначенных выводах. |
| Group_Out_8266 | ESP8266 | FastPinMode_8266_v2.1_(Code_-_Professional).ubi | FastPinMode-Group_Out_8266.ubi | 1, 2 и 10 пинов, выборочные комбинации Добавить пин_2..10. Видимость соответствующего выбора пина, условия _2.._10. Режимы 0/1/2, изменение x, порядок и целостность инициализатора массива. Использовать доступные разные GPIO. |
| NTC_intojon | ESP32 / ESP8266 | NTC_intojon_(Code_-_Professional).ubi | NTC.ubi | B=4300, Ra=9.53, R25=10, ADC_res=1023/1024/4095, NTC_connection=false/true. Diagnostics=false/true — выход Code отсутствует/присутствует; проверить крайние входы ниже 1% и выше 99%, Err/Code и температуру в рабочем диапазоне. |
| DeviceHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-DeviceHA.ubi | Один экземпляр. Общие MQTT параметры, порт 1883/1884, URL пустой/ручной/none, расширенный Unique ID false/true, Keep-Alive 15/другое. Reconnect по фронту, Connected, единая инициализация MQTT. |
| SwitchHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-SwitchHA.ubi | ID/имя/иконка, пустой/непустой класс и категория, оптимистичный режим и Retain false/true. InitState, Toggle, Avail, Led; команда HA через onSwitchCommand(bool, HASwitch*). |
| BinarySensorHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-BinarySensorHA.ubi | Класс/категория пустые и заданные, таймаут устаревания 0/ненулевой, задержка выключения 0/ненулевая. State/Avail/DelayedState, смена состояния и истечение таймаута. |
| ButtonHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-ButtonHA.ubi | ID/имя/иконка, классы restart/identify/update и пустой, категория, Retain false/true. Avail и импульс Pressed после onButtonCommand(HAButton*). |
| SensorNumHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-SensorNumHA.ubi | Точность PrecisionP0..P3, единица/класс/State Class/категория пустые и заданные, интервал 1000 мс и иной, гистерезис 0/ненулевой, Force Update false/true. Value/Send/Avail, сравнить публикацию при изменении и по принуждению. |
| SensorTextHA | ESP32 / ESP8266 | FLProgHA_V2.0b (Code - Professional).ubi | FLProgHA-SensorTextHA.ubi | ID/имя/иконка, категория пустая и заданная, таймаут 0/ненулевой, Force Update false/true. Value/Send/Avail, пустой и изменившийся текст, принудительная публикация. |

## Порядок ручной проверки

1. На одинаковом профиле платы открыть оригинальный и новый UBI, сверить типы, метки контактов, настройки параметров, видимость и назначение ресурсов. Записать результат отдельно для каждого условия таблицы.
2. Проверить компиляцию с реальными библиотеками и контекстом FLProg. Для LCD ожидается описанный отказ нового UBI. Для FastPinMode требуется ESP8266_FAST_BT1.h, для FLProgHA — ArduinoHA.h. В проверочном окружении 33.1.5 эти два заголовка не найдены.
3. Для 12 многократно используемых блоков проверить два экземпляра с разными параметрами и назначенными ресурсами. DeviceHA должен ограничиваться одним. В пределах одного исходного контейнера общая инициализация, MQTT или ESP-NOW выполняются с общей областью; индивидуальные состояния и callback не должны смешиваться.
4. Для ESP-NOW совместную проверку SendNOW/RecNOW выполнить через Shared/ESP-NOW-shared.ubi. Для репрезентативной совместной проверки DeviceHA, SwitchHA и ButtonHA использовать Shared/FLProgHA-shared.ubi. Остальные три HA-блока представлены отдельными UBI, которые содержат свой общий контекст. При добавлении в один реальный проект не заменять единый исходный контейнер несколькими независимыми MQTT-контейнерами.
5. В FastPinMode сверить также порядок параметров в форме. В новых UBI физические пины находятся после обычных параметров, хотя их типы, условия и ссылки сохранены. Для LCD/NTC обратить внимание на перенос чистых вспомогательных функций из Functions common в Declare instance. У всех 13 новых UBI действует read-only шаблон Professional; флаги количества экземпляров совпадают с оригиналом.

Аппаратные действия и связь с реальной сетью выполняет пользователь при наличии соответствующего оборудования. Автоматическая проверка на этапе 33.1.5 прошивку контроллеров и ручную работу во FLProg не выполняла.
