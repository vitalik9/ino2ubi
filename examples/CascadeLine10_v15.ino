/* Название блока: CascadeLine10
   Назначение: Каскадное включение/выключение технологической линии до 10 каналов с контролем обратных связей и сохранением аварии в EEPROM.
   Алгоритм:
   - В setup() один раз инициализирует EEPROM (для ESP32 / ESP8266 / STM32) и внутренние массивы.
   - При первом проходе loop() восстанавливает индекс аварии из EEPROM и инициализирует таймеры.
   - Читает видимые входы fb1..fb10 во внутренние переменные/массив fbs[] с учётом activeCount >= N.
   - По фронту cmdStart (при targetId == blockId) запускает каскадный пуск от 1-го канала к активному пределу с проверкой fbs[] и задержкой delayTime.
   - По фронту cmdStop (при targetId == blockId) запускает каскадный останов (от конца при stopFromEnd == true или с начала).
   - Контролирует рассогласование outs[]/fbs[] по таймауту fbTimeout для активных каналов при currentMode == true; при аварии фиксирует faultIdx, запрашивает импульс pulseOut, гасит каналы до виновника включительно и пишет код аварии в EEPROM.
   - По фронту ackFault сбрасывает аварию и очищает запись в EEPROM.
   - Формирует isReady по совпадению outs[] и fbs[] на активных каналах.
   Входы: cmdStart, cmdStop, stopFromEnd, targetId, ackFault, fb1..fb10 (fb2..fb10 с visible: activeCount >= N).
   Выходы: isReady, faultIdx, pulseOut, out1..out10 (out2..out10 с visible: activeCount >= N).
   Параметры: blockId (ID блока), activeCount (число активных каналов), delayTime (мс), fbTimeout (мс).
   Начальное состояние: выходы и внутренние массивы сброшены, авария считывается из EEPROM при первом проходе loop.
   Зависимости: Arduino.h, EEPROM.h.
*/
#include <Arduino.h>
#include <EEPROM.h>

#define BLOCK_MAX_CHANNELS 10

bool cmdStart = false; // in: cmdStart
bool cmdStop = false; // in: cmdStop
bool stopFromEnd = false; // in: stopFromEnd
long targetId = 0; // in: targetId

bool fb1 = false; // in: fb1
bool fb2 = false; // in: fb2 | visible: activeCount >= 2
bool fb3 = false; // in: fb3 | visible: activeCount >= 3
bool fb4 = false; // in: fb4 | visible: activeCount >= 4
bool fb5 = false; // in: fb5 | visible: activeCount >= 5
bool fb6 = false; // in: fb6 | visible: activeCount >= 6
bool fb7 = false; // in: fb7 | visible: activeCount >= 7
bool fb8 = false; // in: fb8 | visible: activeCount >= 8
bool fb9 = false; // in: fb9 | visible: activeCount >= 9
bool fb10 = false; // in: fb10 | visible: activeCount >= 10
bool ackFault = false; // in: ackFault

bool out1 = false; // out: out1
bool out2 = false; // out: out2 | visible: activeCount >= 2
bool out3 = false; // out: out3 | visible: activeCount >= 3
bool out4 = false; // out: out4 | visible: activeCount >= 4
bool out5 = false; // out: out5 | visible: activeCount >= 5
bool out6 = false; // out: out6 | visible: activeCount >= 6
bool out7 = false; // out: out7 | visible: activeCount >= 7
bool out8 = false; // out: out8 | visible: activeCount >= 8
bool out9 = false; // out: out9 | visible: activeCount >= 9
bool out10 = false; // out: out10 | visible: activeCount >= 10
bool isReady = false; // out: isReady
long faultIdx = 0; // out: faultIdx
bool pulseOut = false; // out: pulseOut

long blockId = 1; // par: ID блока | description: Уникальный адрес блока для cmdStart/cmdStop и смещения EEPROM
long activeCount = 5; // par: Активных каналов | description: Количество отображаемых и рабочих каналов (1..10)
long delayTime = 2000; // par: Задержка шага (мс) | description: Пауза между включением/выключением соседних каналов
long fbTimeout = 3000; // par: Таймаут обратной связи (мс) | description: Допустимое время рассогласования выхода и датчика

bool fbInternal1 = false; // variable
bool fbInternal2 = false; // variable
bool fbInternal3 = false; // variable
bool fbInternal4 = false; // variable
bool fbInternal5 = false; // variable
bool fbInternal6 = false; // variable
bool fbInternal7 = false; // variable
bool fbInternal8 = false; // variable
bool fbInternal9 = false; // variable
bool fbInternal10 = false; // variable

bool outInternal1 = false; // variable
bool outInternal2 = false; // variable
bool outInternal3 = false; // variable
bool outInternal4 = false; // variable
bool outInternal5 = false; // variable
bool outInternal6 = false; // variable
bool outInternal7 = false; // variable
bool outInternal8 = false; // variable
bool outInternal9 = false; // variable
bool outInternal10 = false; // variable

bool fbs[BLOCK_MAX_CHANNELS] = {false}; // variable
bool outs[BLOCK_MAX_CHANNELS] = {false}; // variable
unsigned long fbTimers[BLOCK_MAX_CHANNELS] = {0}; // variable

bool anyFault = false; // variable
bool isRunning = false; // variable
bool currentMode = false; // variable
long validCount = 5; // variable
bool lastStart = false; // variable
bool lastStop = false; // variable
bool oldAck = false; // variable
bool latched = false; // variable
bool initDone = false; // variable
bool pulseActive = false; // variable
unsigned long seqTmr = 0; // variable
int memAddr = 0; // variable

static long clampChannelCount(long value) {
  if (value < 1) return 1;
  if (value > BLOCK_MAX_CHANNELS) return BLOCK_MAX_CHANNELS;
  return value;
}

static void commitEepromIfNeeded() {
#if defined(ARDUINO_ARCH_STM32) || defined(ESP8266) || defined(ESP32)
  EEPROM.commit();
#endif
}

void setup() {
  isRunning = false;
  currentMode = false;
  validCount = BLOCK_MAX_CHANNELS;
  lastStart = false;
  lastStop = false;
  oldAck = false;
  latched = false;
  anyFault = false;
  faultIdx = 0;
  isReady = false;
  initDone = false;
  pulseActive = false;
  pulseOut = false;
  memAddr = 0;

  for (int i = 0; i < BLOCK_MAX_CHANNELS; i++) {
    fbs[i] = false;
    outs[i] = false;
    fbTimers[i] = 0;
  }

#if defined(ARDUINO_ARCH_STM32) || defined(ESP8266) || defined(ESP32)
  EEPROM.begin(512);
#endif
}

void loop() {
  unsigned long nowMs = millis();

  // 1. Однократная инициализация параметров и восстановление аварии из EEPROM
  if (!initDone) {
    validCount = clampChannelCount(activeCount);
    memAddr = (int)((blockId - 1) * 2);
    if (memAddr < 0) memAddr = 0;

    byte savedFault = EEPROM.read(memAddr);
    if (savedFault > BLOCK_MAX_CHANNELS) {
      EEPROM.write(memAddr, 0);
      commitEepromIfNeeded();
      savedFault = 0;
    }

    if (savedFault >= 1 && savedFault <= BLOCK_MAX_CHANNELS) {
      faultIdx = (long)savedFault;
      anyFault = true;
      latched = true;
    } else {
      faultIdx = 0;
      anyFault = false;
      latched = false;
    }

    for (int i = 0; i < BLOCK_MAX_CHANNELS; i++) {
      fbTimers[i] = nowMs;
    }

    initDone = true;
  }

  validCount = clampChannelCount(activeCount);

  // Безопасное чтение условных входов во внутренние переменные без роли
  fbInternal1 = fb1;
  fbInternal2 = false;
  if (activeCount >= 2) fbInternal2 = fb2;
  fbInternal3 = false;
  if (activeCount >= 3) fbInternal3 = fb3;
  fbInternal4 = false;
  if (activeCount >= 4) fbInternal4 = fb4;
  fbInternal5 = false;
  if (activeCount >= 5) fbInternal5 = fb5;
  fbInternal6 = false;
  if (activeCount >= 6) fbInternal6 = fb6;
  fbInternal7 = false;
  if (activeCount >= 7) fbInternal7 = fb7;
  fbInternal8 = false;
  if (activeCount >= 8) fbInternal8 = fb8;
  fbInternal9 = false;
  if (activeCount >= 9) fbInternal9 = fb9;
  fbInternal10 = false;
  if (activeCount >= 10) fbInternal10 = fb10;

  fbs[0] = fbInternal1;
  fbs[1] = fbInternal2;
  fbs[2] = fbInternal3;
  fbs[3] = fbInternal4;
  fbs[4] = fbInternal5;
  fbs[5] = fbInternal6;
  fbs[6] = fbInternal7;
  fbs[7] = fbInternal8;
  fbs[8] = fbInternal9;
  fbs[9] = fbInternal10;

  // 2. Сброс аварии по переднему фронту ackFault
  if (ackFault && !oldAck) {
    anyFault = false;
    faultIdx = 0;
    latched = false;

    EEPROM.write(memAddr, 0);
    commitEepromIfNeeded();

    for (int i = 0; i < BLOCK_MAX_CHANNELS; i++) {
      fbTimers[i] = nowMs;
    }
  }
  oldAck = ackFault;

  // Безопасный сброс неактивных элементов внутренних массивов
  for (int i = 0; i < BLOCK_MAX_CHANNELS; i++) {
    if (i >= validCount) {
      outs[i] = false;
      fbs[i] = false;
      fbTimers[i] = nowMs;
    }
  }

  // Если сохранённый индекс аварии вышел за новый диапазон — сбрасываем
  if (anyFault && faultIdx > validCount) {
    faultIdx = 0;
    anyFault = false;
    latched = false;
  }

  // 3. Контроль обратных связей среди активных каналов
  unsigned long fbLimit = fbTimeout > 0 ? (unsigned long)fbTimeout : 0UL;
  for (int i = 0; i < validCount; i++) {
    if (!currentMode) {
      fbTimers[i] = nowMs;
      continue;
    }

    bool mismatch = (outs[i] && !fbs[i]) || (!outs[i] && fbs[i]);
    if (mismatch) {
      if ((unsigned long)(nowMs - fbTimers[i]) >= fbLimit) {
        if (!latched) {
          anyFault = true;
          faultIdx = (long)(i + 1);
          latched = true;
          pulseActive = true;

          EEPROM.write(memAddr, (byte)faultIdx);
          commitEepromIfNeeded();
        }
      }
    } else {
      fbTimers[i] = nowMs;
    }
  }

  // 4. Аварийная отсечка до виновника включительно
  if (anyFault && latched && faultIdx > 0) {
    long zeroBasedIdx = faultIdx - 1;
    for (int i = 0; i < validCount; i++) {
      if (i <= zeroBasedIdx) {
        outs[i] = false;
      }
    }
  }

  // 5. Команды пуска и остановки с проверкой targetId
  if (cmdStart && !lastStart) {
    if (targetId == blockId) {
      isRunning = true;
      currentMode = true;
      seqTmr = nowMs;
      for (int i = 0; i < validCount; i++) {
        fbTimers[i] = nowMs;
      }
    }
  }
  lastStart = cmdStart;

  if (cmdStop && !lastStop) {
    if (targetId == blockId) {
      isRunning = true;
      currentMode = false;
      seqTmr = nowMs;
      pulseActive = true;
    }
  }
  lastStop = cmdStop;

  // 6. Каскадный пуск / останов
  unsigned long stepDelay = delayTime > 0 ? (unsigned long)delayTime : 0UL;
  if (currentMode) {
    if (anyFault) {
      isRunning = false;
    }

    if (isRunning) {
      bool priorElementsReady = true;
      for (int i = 0; i < validCount; i++) {
        if (outs[i] && !fbs[i]) {
          priorElementsReady = false;
          break;
        }
      }

      if (priorElementsReady) {
        long nextToTurnOn = -1;
        for (int i = 0; i < validCount; i++) {
          if (!outs[i]) {
            nextToTurnOn = i;
            break;
          }
        }

        if (nextToTurnOn != -1) {
          if ((unsigned long)(nowMs - seqTmr) >= stepDelay) {
            outs[nextToTurnOn] = true;
            fbTimers[nextToTurnOn] = nowMs;
            seqTmr = nowMs;
          }
        } else {
          isRunning = false;
        }
      }
    }
  } else {
    if (isRunning) {
      long nextToTurnOff = -1;
      if (stopFromEnd) {
        for (int i = (int)(validCount - 1); i >= 0; i--) {
          if (outs[i]) {
            nextToTurnOff = i;
            break;
          }
        }
      } else {
        for (int i = 0; i < validCount; i++) {
          if (outs[i]) {
            nextToTurnOff = i;
            break;
          }
        }
      }

      if (nextToTurnOff != -1) {
        if ((unsigned long)(nowMs - seqTmr) >= stepDelay) {
          outs[nextToTurnOff] = false;
          fbTimers[nextToTurnOff] = nowMs;
          seqTmr = nowMs;
        }
      } else {
        isRunning = false;
      }
    }
  }

  // 7. Готовность линии по активным каналам
  bool readyCheck = !anyFault;
  for (int i = 0; i < validCount; i++) {
    if (!outs[i] || !fbs[i]) {
      readyCheck = false;
      break;
    }
  }
  isReady = readyCheck;

  // Простое присваивание импульсного выхода (при необходимости вынесите в фрагмент INO2UBI)
  pulseOut = pulseActive;
  pulseActive = false;

  // Выгрузка состояния на выходы
  outInternal1 = outs[0];
  outInternal2 = outs[1];
  outInternal3 = outs[2];
  outInternal4 = outs[3];
  outInternal5 = outs[4];
  outInternal6 = outs[5];
  outInternal7 = outs[6];
  outInternal8 = outs[7];
  outInternal9 = outs[8];
  outInternal10 = outs[9];

  out1 = outInternal1;
  out2 = outInternal2;
  out3 = outInternal3;
  out4 = outInternal4;
  out5 = outInternal5;
  out6 = outInternal6;
  out7 = outInternal7;
  out8 = outInternal8;
  out9 = outInternal9;
  out10 = outInternal10;
}