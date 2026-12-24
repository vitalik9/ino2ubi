#include <Arduino.h>

int lampTicks = 0;
bool LimitLamp = false; // out

void setup() {
  lampTicks = 0;
}

void loop() {
  if (lampTicks < 10) ++lampTicks;
  LimitLamp = lampTicks >= 3;
}
