// INO2UBI_FULL_COPY
// Реконструкция INO по выбранным нативным условиям FLProg
#include <Arduino.h>
#include <stm32f1xx_hal.h>
#include <stm32f1xx.h>

#define MASK 0b0001U
int Out; // out: Out

struct Data { int v; };
Data data;
class Counter { public: int value=0; void tick(){value++;} };
Counter counter;
TIM_TypeDef *timer=TIM2;
GPIO_TypeDef *port=GPIOA;
uint16_t vals[2]={0x10U,0b11U};
void update();
void update() {
counter.tick(); data.v+=counter.value; timer->CCR1=vals[0]; port->ODR^=MASK;
}

void setup() {
{
RCC->APB2ENR|=RCC_APB2ENR_IOPAEN; RCC->APB1ENR|=RCC_APB1ENR_TIM2EN;
}

}
void loop() {
{
update();
#if defined(STM32F103xB)
Out=data.v;
#else
Out=0;
#endif
}

}