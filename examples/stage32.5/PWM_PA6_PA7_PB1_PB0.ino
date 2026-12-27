#include <Arduino.h>
// Реконструкция из UBI/UBL


unsigned long pulsePA6; // in: pulsePA6
unsigned long pulsePA7; // in: pulsePA7
unsigned long pulsePB0; // in: pulsePB0
unsigned long pulsePB1; // in: pulsePB1
bool EnPA6; // in: EnPA6
bool EnPA7; // in: EnPA7
bool EnPB0; // in: EnPB0
bool EnPB1; // in: EnPB1
unsigned long FREQ = 50; // par: FREQ
unsigned long period_us;
unsigned long arr_value;
unsigned long psc_value;

const unsigned long TIMER_CLK = 72000000UL;
void setup() {
// GPIOA + GPIOB
    RCC->APB2ENR |= RCC_APB2ENR_IOPAEN;
    RCC->APB2ENR |= RCC_APB2ENR_IOPBEN;

    // PA6 → AF push pull
    GPIOA->CRL &= ~(0xF << 24);
    GPIOA->CRL |=  (0xB << 24);

    // PA7 → AF push pull
    GPIOA->CRL &= ~(0xF << 28);
    GPIOA->CRL |=  (0xB << 28);

    // PB0 → AF push‑pull (TIM3_CH3)
    GPIOB->CRL &= ~(0xF << 0);
    GPIOB->CRL |=  (0xB << 0);

    // PB1 → AF push‑pull (TIM3_CH4)
    GPIOB->CRL &= ~(0xF << 4);
    GPIOB->CRL |=  (0xB << 4);

    // Расчёт таймера
    period_us = 1000000UL / FREQ;
    psc_value = (TIMER_CLK / 1000000UL) - 1;
    arr_value = period_us - 1;

    RCC->APB1ENR |= RCC_APB1ENR_TIM3EN;

    TIM3->PSC = psc_value;
    TIM3->ARR = arr_value;

    // CH1 (PA6)
    TIM3->CCMR1 &= ~(7 << 4);
    TIM3->CCMR1 |=  (6 << 4);
    TIM3->CCMR1 |= TIM_CCMR1_OC1PE;

    // CH2 (PA7)
    TIM3->CCMR1 &= ~(7 << 12);
    TIM3->CCMR1 |=  (6 << 12);
    TIM3->CCMR1 |= TIM_CCMR1_OC2PE;

    // CH3 (PB0)
    TIM3->CCMR2 &= ~(7 << 4);
    TIM3->CCMR2 |=  (6 << 4);
    TIM3->CCMR2 |= TIM_CCMR2_OC3PE;

    // CH4 (PB1)
    TIM3->CCMR2 &= ~(7 << 12);
    TIM3->CCMR2 |=  (6 << 12);
    TIM3->CCMR2 |= TIM_CCMR2_OC4PE;

    // Enable outputs
    TIM3->CCER |= TIM_CCER_CC1E;
    TIM3->CCER |= TIM_CCER_CC2E;
    TIM3->CCER |= TIM_CCER_CC3E;
    TIM3->CCER |= TIM_CCER_CC4E;   // PB1

    TIM3->CR1 |= TIM_CR1_ARPE;
    TIM3->EGR |= TIM_EGR_UG;
    TIM3->CR1 |= TIM_CR1_CEN;
}
void loop() {
if (pulsePA6 > period_us) pulsePA6 = period_us;
    if (pulsePA7 > period_us) pulsePA7 = period_us;
    if (pulsePB0 > period_us) pulsePB0 = period_us;
    if (pulsePB1 > period_us) pulsePB1 = period_us;

    TIM3->CCR1 = pulsePA6;
    TIM3->CCR2 = pulsePA7;
    TIM3->CCR3 = pulsePB0;
    TIM3->CCR4 = pulsePB1;      // PB1 CH4

    if (EnPA6) TIM3->CCER |=  TIM_CCER_CC1E;
    else       TIM3->CCER &= ~TIM_CCER_CC1E;

    if (EnPA7) TIM3->CCER |=  TIM_CCER_CC2E;
    else       TIM3->CCER &= ~TIM_CCER_CC2E;

    if (EnPB0) TIM3->CCER |=  TIM_CCER_CC3E;
    else       TIM3->CCER &= ~TIM_CCER_CC3E;

    if (EnPB1) TIM3->CCER |=  TIM_CCER_CC4E;
    else       TIM3->CCER &= ~TIM_CCER_CC4E;
}
