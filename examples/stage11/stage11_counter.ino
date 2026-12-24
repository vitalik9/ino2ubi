#include <Arduino.h>

const int probeStart = 5;
int probeCounter = probeStart;
int threshold = 9;
bool DebugEnabled = true; // par
bool Reset = false; // in
int Out = 0; // out
bool Reached = false; // out

int probeAdvance() {
  if (probeCounter < 20) ++probeCounter;
  return probeCounter;
}

void setup() {
  probeCounter = static_cast<int>(probeStart);
}

void loop() {
  if (Reset) probeCounter = static_cast<int>(probeStart);
  Out = probeAdvance();
  Reached = Out >= threshold;
}
