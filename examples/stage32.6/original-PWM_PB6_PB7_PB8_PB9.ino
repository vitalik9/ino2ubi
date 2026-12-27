// INO2UBI_FULL_COPY
// Реконструкция из UBI/UBL


unsigned long pulsePB6; // in: pulsePB6
unsigned long pulsePB7; // in: pulsePB7
unsigned long pulsePB8; // in: pulsePB8
unsigned long pulsePB9; // in: pulsePB9
bool EnPB6; // in: EnPB6
bool EnPB7; // in: EnPB7
bool EnPB8; // in: EnPB8
bool EnPB9; // in: EnPB9
unsigned long FREQ = 50; // par: FREQ
unsigned long period_us;
unsigned long arr_value;
unsigned long psc_value;

const unsigned long TIMER_CLK = 72000000UL;
void setup() {
RCC->APB2ENR |= RCC_APB2ENR_IOPBEN;
    RCC->APB1ENR |= RCC_APB1ENR_TIM4EN;

    GPIOB->CRL &= ~(0xF << 24);
    GPIOB->CRL |=  (0xB << 24);

    GPIOB->CRL &= ~(0xF << 28);
    GPIOB->CRL |=  (0xB << 28);

    GPIOB->CRH &= ~(0xF << 0);
    GPIOB->CRH |=  (0xB << 0);

    GPIOB->CRH &= ~(0xF << 4);
    GPIOB->CRH |=  (0xB << 4);

    period_us = 1'000'000UL / FREQ;
    psc_value = (TIMER_CLK / 1'000'000UL) - 1;
    arr_value = period_us - 1;

    TIM4->PSC = psc_value;
    TIM4->ARR = arr_value;

    TIM4->CCMR1 &= ~(7 << 4);
    TIM4->CCMR1 |=  (6 << 4);
    TIM4->CCMR1 |= TIM_CCMR1_OC1PE;

    TIM4->CCMR1 &= ~(7 << 12);
    TIM4->CCMR1 |=  (6 << 12);
    TIM4->CCMR1 |= TIM_CCMR1_OC2PE;

    TIM4->CCMR2 &= ~(7 << 4);
    TIM4->CCMR2 |=  (6 << 4);
    TIM4->CCMR2 |= TIM_CCMR2_OC3PE;

    TIM4->CCMR2 &= ~(7 << 12);
    TIM4->CCMR2 |=  (6 << 12);
    TIM4->CCMR2 |= TIM_CCMR2_OC4PE;

    TIM4->CCER |= TIM_CCER_CC1E;
    TIM4->CCER |= TIM_CCER_CC2E;
    TIM4->CCER |= TIM_CCER_CC3E;
    TIM4->CCER |= TIM_CCER_CC4E;

    TIM4->CR1 |= TIM_CR1_ARPE;
    TIM4->EGR |= TIM_EGR_UG;
    TIM4->CR1 |= TIM_CR1_CEN;
}
void loop() {
if (pulsePB6 > period_us) pulsePB6 = period_us;
    if (pulsePB7 > period_us) pulsePB7 = period_us;
    if (pulsePB8 > period_us) pulsePB8 = period_us;
    if (pulsePB9 > period_us) pulsePB9 = period_us;

    TIM4->CCR1 = pulsePB6;
    TIM4->CCR2 = pulsePB7;
    TIM4->CCR3 = pulsePB8;
    TIM4->CCR4 = pulsePB9;

    if (EnPB6) TIM4->CCER |=  TIM_CCER_CC1E;
    else       TIM4->CCER &= ~TIM_CCER_CC1E;

    if (EnPB7) TIM4->CCER |=  TIM_CCER_CC2E;
    else       TIM4->CCER &= ~TIM_CCER_CC2E;

    if (EnPB8) TIM4->CCER |=  TIM_CCER_CC3E;
    else       TIM4->CCER &= ~TIM_CCER_CC3E;

    if (EnPB9) TIM4->CCER |=  TIM_CCER_CC4E;
    else       TIM4->CCER &= ~TIM_CCER_CC4E;
}
