#include <Arduino.h>
// Реконструкция из UBI/UBL


unsigned long pulsePA8; // in: pulsePA8
unsigned long pulsePA9; // in: pulsePA9
unsigned long pulsePA10; // in: pulsePA10
bool EnPA8; // in: EnPA8
bool EnPA9; // in: EnPA9
bool EnPA10; // in: EnPA10
unsigned long FREQ = 50; // par: FREQ
unsigned long period_us;
unsigned long arr_value;
unsigned long psc_value;

const unsigned long TIMER_CLK = 72000000UL;
void setup() {
RCC->APB2ENR |= RCC_APB2ENR_IOPAEN;
    RCC->APB2ENR |= RCC_APB2ENR_TIM1EN;

    // PA8 TIM1_CH1
    GPIOA->CRH &= ~(0xF << 0);
    GPIOA->CRH |=  (0xB << 0);

    // PA9 TIM1_CH2
    GPIOA->CRH &= ~(0xF << 4);
    GPIOA->CRH |=  (0xB << 4);

    // PA10 TIM1_CH3
    GPIOA->CRH &= ~(0xF << 8);
    GPIOA->CRH |=  (0xB << 8);

    period_us = 1000000UL / FREQ;
    psc_value = (TIMER_CLK / 1000000UL) - 1;
    arr_value = period_us - 1;

    TIM1->PSC = psc_value;
    TIM1->ARR = arr_value;

    // CH1
    TIM1->CCMR1 &= ~(7 << 4);
    TIM1->CCMR1 |=  (6 << 4);
    TIM1->CCMR1 |= TIM_CCMR1_OC1PE;

    // CH2
    TIM1->CCMR1 &= ~(7 << 12);
    TIM1->CCMR1 |=  (6 << 12);
    TIM1->CCMR1 |= TIM_CCMR1_OC2PE;

    // CH3 (в регистре CCMR2)
    TIM1->CCMR2 &= ~(7 << 4);
    TIM1->CCMR2 |=  (6 << 4);
    TIM1->CCMR2 |= TIM_CCMR2_OC3PE;

    TIM1->CCER |= TIM_CCER_CC1E;
    TIM1->CCER |= TIM_CCER_CC2E;
    TIM1->CCER |= TIM_CCER_CC3E;

    TIM1->CR1 |= TIM_CR1_ARPE;
    TIM1->EGR |= TIM_EGR_UG;
    TIM1->BDTR |= TIM_BDTR_MOE;
    TIM1->CR1 |= TIM_CR1_CEN;
}
void loop() {
 if (pulsePA8 > period_us)  pulsePA8  = period_us;
    if (pulsePA9 > period_us)  pulsePA9  = period_us;
    if (pulsePA10 > period_us) pulsePA10 = period_us;

    TIM1->CCR1 = pulsePA8;
    TIM1->CCR2 = pulsePA9;
    TIM1->CCR3 = pulsePA10;

    if (EnPA8)  TIM1->CCER |=  TIM_CCER_CC1E;
    else        TIM1->CCER &= ~TIM_CCER_CC1E;

    if (EnPA9)  TIM1->CCER |=  TIM_CCER_CC2E;
    else        TIM1->CCER &= ~TIM_CCER_CC2E;

    if (EnPA10) TIM1->CCER |=  TIM_CCER_CC3E;
    else        TIM1->CCER &= ~TIM_CCER_CC3E;
}
