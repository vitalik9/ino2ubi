// INO2UBI_FULL_COPY
// Реконструкция INO по выбранным нативным условиям FLProg
#include <Arduino.h>
#include <HardwareTimer.h>
unsigned long Duty; // in: Duty
unsigned long FREQ = 1000; // par: FREQ


HardwareTimer pwm(TIM2);

void setup() {
{
{
  unsigned long ubi_local_numeric_FREQ = FREQ;
pwm.setMode(1,TIMER_OUTPUT_COMPARE_PWM1,PA0); pwm.setOverflow(ubi_local_numeric_FREQ,HERTZ_FORMAT); pwm.resume();
}
}

}
void loop() {
{
pwm.setCaptureCompare(1,Duty,PERCENT_COMPARE_FORMAT);
}

}