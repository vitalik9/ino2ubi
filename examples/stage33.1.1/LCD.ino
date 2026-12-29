// Реконструкция из UBI/UBL
// Остальные нативные фрагменты и их условия доступны на вкладке «Код и условия».
// Условия генерации не вычислены. Условные фрагменты сохранены отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Фрагмент «CharReload» (loop/insert, условие генерации) сохранён отдельно.
// INO2UBI_RECONSTRUCTION_INCOMPLETE: Условия генерации или видимости контактов и параметров требуют нативного контекста.
bool in_reload; // in: Reload
char out_char; // out: Char
byte Char_ID = 0; // par: Char_ID
String Char_Bits = "00000,01010,11111,11111,11111,01110,00100,00000"; // par: Char_Bits
byte LCD_ID = 1; // par: LCD_ID
bool Use_Reload = false; // par: Use_Reload
uint8_t ITJ_data[8] = {0};
bool ITJ_valid = false;
bool ITJ_loaded = false;
bool ITJ_pending = false;
bool ITJ_parseChar(const char* bits, uint8_t* data)
{
    if (!bits || !data) return false;

    for (uint8_t row = 0; row < 8; row++)
    {
        uint8_t value = 0;

        for (uint8_t col = 0; col < 5; col++)
        {
            if (*bits != '0' && *bits != '1')
                return false;

            value = (value << 1) | (*bits - '0');
            bits++;
        }

        data[row] = value;

        if (row < 7)
        {
            if (*bits != ',') return false;
            bits++;
        }
    }

    return *bits == '\0';
}
void setup() {
ITJ_valid = ITJ_parseChar(
    Char_Bits,
    ITJ_data
);

ITJ_loaded = false;
}
void loop() {
// FLProg · CharReload · Reload_Enabled · true · см. «Код и условия»
{
    uint8_t lcd = LCD_ID;
    uint8_t slot = Char_ID;
    uint8_t activeLCD = 0;

    static uint8_t lastActive = 0;
    static uint32_t activeSince = 0;

    out_char = ' ';

    if (RT_HW_lcd44780.checkNum(lcd))
    {
        auto* base = RT_HW_lcd44780.ptr[lcd];
        uint8_t lcdDir = base->dir;

        if (lcdDir != 90 && lcdDir != 60)
        {
            ITJ_loaded = false;
        }

        if (lcdDir == 90 && base->extEN)
        {
            activeLCD = lcd;
        }
        else if (lcdDir == 60 &&
                 (base->mi == 'I' || base->mi == 'i'))
        {
            for (uint8_t n = 1; n <= 15; n++)
            {
                if (!RT_HW_lcd44780.checkNum(n))
                    continue;

                auto* dev = RT_HW_lcd44780.ptr[n];

                if (dev->mi == base->mi &&
                    dev->dvI.addr == base->dvI.addr &&
                    dev->dvI.bus == base->dvI.bus &&
                    dev->dvI.expander == base->dvI.expander &&
                    dev->dvI.channel == base->dvI.channel &&
                    dev->dir == 90 &&
                    dev->extEN)
                {
                    activeLCD = n;
                    break;
                }
            }
        }

        if (activeLCD != lastActive)
        {
            lastActive = activeLCD;
            activeSince = millis();
        }

        if (ITJ_valid && slot < 8)
        {
            if (activeLCD != 0 &&
                (uint32_t)(millis() - activeSince) >= 5 &&
                (!ITJ_loaded ||
                  ITJ_pending) &&
                RT_HW_lcd44780.getBusy(activeLCD))
            {
                bool ok = RT_HW_lcd44780.deviceSend(
                    activeLCD, 1,
                    0x40 | (slot << 3), 'I', 50
                );

                for (uint8_t i = 0; i < 8 && ok; i++)
                {
                    ok = RT_HW_lcd44780.deviceSend(
                        activeLCD, 1,
                        ITJ_data[i],
                        'D', 50
                    );

                    if (RT_HW_lcd44780.ptr[activeLCD]->codeErr)
                        ok = false;
                }

                bool restored = RT_HW_lcd44780.deviceSend(
                    activeLCD, 1, 0x80, 'I', 50
                );

                ITJ_loaded =
                    ok && restored &&
                    !RT_HW_lcd44780.ptr[activeLCD]->codeErr;

                if (ITJ_loaded)
                {
                    ITJ_pending = false;
                }

                RT_HW_lcd44780.clearBusy(activeLCD);
            }

            if (ITJ_loaded)
            {
                out_char = (char)slot;
            }
        }
    }
    else
    {
        ITJ_loaded = false;
        lastActive = 0;
    }
}
}
