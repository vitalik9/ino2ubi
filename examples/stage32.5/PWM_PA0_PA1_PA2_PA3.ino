#include <Arduino.h>
// Реконструкция из UBI/UBL


unsigned long pulsePA0; // in: pulsePA0
unsigned long pulsePA1; // in: pulsePA1
unsigned long pulsePA2; // in: pulsePA2
unsigned long pulsePA3; // in: pulsePA3
bool EnPA0; // in: EnPA0
bool EnPA1; // in: EnPA1
bool EnPA2; // in: EnPA2
bool EnPA3; // in: EnPA3
unsigned long FREQ = 50; // par: FREQ
unsigned long period_us;
unsigned long arr_value;
unsigned long psc_value;

const unsigned long TIMER_CLK = 72000000UL;
void setup() {
RCC->APB2ENR |= RCC_APB2ENR_IOPAEN;

    // PA0, PA1, PA2, PA3 = AF push‑pull (1011)
    GPIOA->CRL &= ~(0xFFFF);
    GPIOA->CRL |=  (0xBBBB);

    period_us = 1000000UL / FREQ;
    psc_value = (TIMER_CLK / 1000000UL) - 1;
    arr_value = period_us - 1;

    RCC->APB1ENR |= RCC_APB1ENR_TIM2EN;

    TIM2->PSC = psc_value;
    TIM2->ARR = arr_value;

    // CH1 PA0
    TIM2->CCMR1 &= ~(7 << 4);
    TIM2->CCMR1 |=  (6 << 4);
    TIM2->CCMR1 |= TIM_CCMR1_OC1PE;

    // CH2 PA1
    TIM2->CCMR1 &= ~(7 << 12);
    TIM2->CCMR1 |=  (6 << 12);
    TIM2->CCMR1 |= TIM_CCMR1_OC2PE;

    // CH3 PA2
    TIM2->CCMR2 &= ~(7 << 4);
    TIM2->CCMR2 |=  (6 << 4);
    TIM2->CCMR2 |= TIM_CCMR2_OC3PE;

    // CH4 PA3
    TIM2->CCMR2 &= ~(7 << 12);
    TIM2->CCMR2 |=  (6 << 12);
    TIM2->CCMR2 |= TIM_CCMR2_OC4PE;

    // Enable channels
    TIM2->CCER |= TIM_CCER_CC1E;
    TIM2->CCER |= TIM_CCER_CC2E;
    TIM2->CCER |= TIM_CCER_CC3E;
    TIM2->CCER |= TIM_CCER_CC4E;

    TIM2->CR1 |= TIM_CR1_ARPE;
    TIM2->EGR |= TIM_EGR_UG;
    TIM2->CR1 |= TIM_CR1_CEN;
}
void loop() {
if (pulsePA0 > period_us) pulsePA0 = period_us;
    if (pulsePA1 > period_us) pulsePA1 = period_us;
    if (pulsePA2 > period_us) pulsePA2 = period_us;
    if (pulsePA3 > period_us) pulsePA3 = period_us;

    TIM2->CCR1 = pulsePA0;
    TIM2->CCR2 = pulsePA1;
    TIM2->CCR3 = pulsePA2;
    TIM2->CCR4 = pulsePA3;

    if (EnPA0) TIM2->CCER |=  TIM_CCER_CC1E;
    else       TIM2->CCER &= ~TIM_CCER_CC1E;

    if (EnPA1) TIM2->CCER |=  TIM_CCER_CC2E;
    else       TIM2->CCER &= ~TIM_CCER_CC2E;

    if (EnPA2) TIM2->CCER |=  TIM_CCER_CC3E;
    else       TIM2->CCER &= ~TIM_CCER_CC3E;

    if (EnPA3) TIM2->CCER |=  TIM_CCER_CC4E;
    else       TIM2->CCER &= ~TIM_CCER_CC4E;
}
