// Реконструкция из UBI/UBL
// Условия и разделы генерации восстановлены в метаданных INO и доступны на вкладке «Код и условия».
bool in_reload; // in: Reload | visible: Use_Reload == true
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
// FLProg · CharLoop · Нативное условие UBI · none · см. «Код и условия»
}
// INO2UBI_GENERATION_REQUIRED
// INO2UBI_GENERATION_V1 {"conditions":[{"name":"Reload_Enabled","scope":"instance","parts":[{"parameter":"Use_Reload","operator":"==","value":true,"not":false,"nativeValueType":"BooleanDataType"}],"fromIno":true}],"visibility":[{"name":"in_reload","role":"input","type":"bool","condition":"Reload_Enabled","conditionType":"true","visible":"Use_Reload == true"}],"parameters":{"Char_ID":{"type":"byte","fields":{"scope":"instance","species":"select","choices":[{"value":"0","label":"0"},{"value":"1","label":"1"},{"value":"2","label":"2"},{"value":"3","label":"3"},{"value":"4","label":"4"},{"value":"5","label":"5"},{"value":"6","label":"6"},{"value":"7","label":"7"}],"folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"Char_Bits":{"type":"String","fields":{"scope":"instance","species":"input","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false,"nativeLiteralString":true}},"LCD_ID":{"type":"byte","fields":{"scope":"instance","species":"input","minimumValue":"1","maximumValue":"15","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}},"Use_Reload":{"type":"bool","fields":{"scope":"instance","species":"checkbox","checkboxText":"Enable Reload input","folder":[],"descriptionFormat":"string","isInsertWithoutBrackets":false}}},"codeParts":[{"name":"CharReload","section":"loop","position":"insert","scope":"instance","source":"{\n    static bool ITJ_prevReload = false;\n\n    bool reloadNow = in_reload;\n\n    if (reloadNow && !ITJ_prevReload)\n    {\n        ITJ_pending = true;\n    }\n\n    ITJ_prevReload = reloadNow;\n}","conditionType":"true","condition":"Reload_Enabled","nativeKey":846},{"name":"CharLoop","section":"loop","position":"insert","scope":"instance","source":"{\n    uint8_t lcd = LCD_ID;\n    uint8_t slot = Char_ID;\n    uint8_t activeLCD = 0;\n\n    static uint8_t lastActive = 0;\n    static uint32_t activeSince = 0;\n\n    out_char = ' ';\n\n    if (RT_HW_lcd44780.checkNum(lcd))\n    {\n        auto* base = RT_HW_lcd44780.ptr[lcd];\n        uint8_t lcdDir = base->dir;\n\n        if (lcdDir != 90 && lcdDir != 60)\n        {\n            ITJ_loaded = false;\n        }\n\n        if (lcdDir == 90 && base->extEN)\n        {\n            activeLCD = lcd;\n        }\n        else if (lcdDir == 60 &&\n                 (base->mi == 'I' || base->mi == 'i'))\n        {\n            for (uint8_t n = 1; n <= 15; n++)\n            {\n                if (!RT_HW_lcd44780.checkNum(n))\n                    continue;\n\n                auto* dev = RT_HW_lcd44780.ptr[n];\n\n                if (dev->mi == base->mi &&\n                    dev->dvI.addr == base->dvI.addr &&\n                    dev->dvI.bus == base->dvI.bus &&\n                    dev->dvI.expander == base->dvI.expander &&\n                    dev->dvI.channel == base->dvI.channel &&\n                    dev->dir == 90 &&\n                    dev->extEN)\n                {\n                    activeLCD = n;\n                    break;\n                }\n            }\n        }\n\n        if (activeLCD != lastActive)\n        {\n            lastActive = activeLCD;\n            activeSince = millis();\n        }\n\n        if (ITJ_valid && slot < 8)\n        {\n            if (activeLCD != 0 &&\n                (uint32_t)(millis() - activeSince) >= 5 &&\n                (!ITJ_loaded ||\n                  ITJ_pending) &&\n                RT_HW_lcd44780.getBusy(activeLCD))\n            {\n                bool ok = RT_HW_lcd44780.deviceSend(\n                    activeLCD, 1,\n                    0x40 | (slot << 3), 'I', 50\n                );\n\n                for (uint8_t i = 0; i < 8 && ok; i++)\n                {\n                    ok = RT_HW_lcd44780.deviceSend(\n                        activeLCD, 1,\n                        ITJ_data[i],\n                        'D', 50\n                    );\n\n                    if (RT_HW_lcd44780.ptr[activeLCD]->codeErr)\n                        ok = false;\n                }\n\n                bool restored = RT_HW_lcd44780.deviceSend(\n                    activeLCD, 1, 0x80, 'I', 50\n                );\n\n                ITJ_loaded =\n                    ok && restored &&\n                    !RT_HW_lcd44780.ptr[activeLCD]->codeErr;\n\n                if (ITJ_loaded)\n                {\n                    ITJ_pending = false;\n                }\n\n                RT_HW_lcd44780.clearBusy(activeLCD);\n            }\n\n            if (ITJ_loaded)\n            {\n                out_char = (char)slot;\n            }\n        }\n    }\n    else\n    {\n        ITJ_loaded = false;\n        lastActive = 0;\n    }\n}","conditionType":"none","nativeKey":1037}],"checksum":"e0ca5bb3"}
