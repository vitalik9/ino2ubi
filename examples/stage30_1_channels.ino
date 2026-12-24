long activeCount = 5; // par: Активных каналов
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
bool invert10 = false; // par: Инверсия канала 10 | visible: activeCount >= 10
void setup() {}
void loop() {
  out1 = fb1;
  out2 = fb2;
  out3 = fb3;
  out4 = fb4;
  out5 = fb5;
  out6 = fb6;
  out7 = fb7;
  out8 = fb8;
  out9 = fb9;
  out10 = fb10 != invert10;
}
