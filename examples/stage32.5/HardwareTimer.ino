#include <Arduino.h>
#include <HardwareTimer.h>
HardwareTimer pwm(TIM2);
unsigned long FREQ=1'000UL; // par
unsigned long Duty; // in
void setup(){pwm.setMode(1,TIMER_OUTPUT_COMPARE_PWM1,PA0); pwm.setOverflow(FREQ,HERTZ_FORMAT); pwm.resume();}
void loop(){pwm.setCaptureCompare(1,Duty,PERCENT_COMPARE_FORMAT);}
