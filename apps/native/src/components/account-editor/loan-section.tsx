import {
    Button,
    Divider,
    HStack,
    Image,
    Picker,
    Spacer,
    Text as SwiftText,
    TextField,
    Toggle,
    useNativeState,
    VStack,
} from "@expo/ui/swift-ui";
import type { ViewModifier } from "@expo/ui/swift-ui/modifiers";
import {
    accessibilityAddTraits,
    accessibilityElement,
    accessibilityHidden,
    accessibilityLabel,
    accessibilityValue,
    buttonStyle,
    datePickerStyle,
    font,
    foregroundStyle,
    frame,
    labelsHidden,
    lineLimit,
    multilineTextAlignment,
    onSubmit,
    onTapGesture,
    pickerStyle,
    submitLabel,
    tag,
    textInputAutocapitalization,
    tint,
} from "@expo/ui/swift-ui/modifiers";

import { BODY, ROW, rowLabel } from "@/components/transaction-form/style";
import { ZonedDatePicker } from "@/components/zoned-date-picker";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { hitArea, outline } from "@/lib/swift-ui-geometry";
import { useDatePickerLocale } from "@/screens/budgets/components/compact-date-picker";

import type { LoanFields } from "./loan-field-types";

const CAPTION = font({ design: "rounded", textStyle: "footnote" });
const HERO = font({ design: "rounded", textStyle: "largeTitle", weight: "bold" });
const CHEVRON = font({ design: "rounded", textStyle: "footnote", weight: "semibold" });
const SECTION = font({ design: "rounded", textStyle: "title3", weight: "semibold" });
const UNSET = "unset";
const MONTH_DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

interface LoanSectionProps {
    fields: LoanFields;
    hairline: ViewModifier[];
    mutedColor: string;
    tintColor: string;
}

export function LoanSection({ fields, hairline, mutedColor, tintColor }: LoanSectionProps) {
    const zone = useLedgerZone(useDatabase());
    const dateLocale = useDatePickerLocale();
    const lenderState = useNativeState(fields.lender);
    const nameState = useNativeState(fields.name);

    if (fields.step === 2) {
        return (
            <VStack spacing={0}>
                <HStack modifiers={ROW}>
                    <Button
                        modifiers={[
                            buttonStyle("plain"),
                            hitArea(outline.rectangle()),
                            accessibilityLabel(fields.backLabel),
                        ]}
                        onPress={fields.onBack}
                    >
                        <HStack spacing={4}>
                            <Image color={tintColor} modifiers={[CHEVRON]} systemName="chevron.left" />
                            <SwiftText modifiers={[BODY, foregroundStyle(tintColor)]}>{fields.backLabel}</SwiftText>
                        </HStack>
                    </Button>
                </HStack>
                <VStack alignment="center" modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY })]} spacing={2}>
                    <SwiftText modifiers={[BODY, rowLabel]}>{fields.monthlyPaymentLabel}</SwiftText>
                    <SwiftText modifiers={[HERO, foregroundStyle(tintColor)]}>{fields.paymentDisplay}</SwiftText>
                    <Button
                        modifiers={[buttonStyle("plain"), accessibilityLabel(fields.changeAmountLabel)]}
                        onPress={fields.onPaymentPress}
                    >
                        <SwiftText modifiers={[BODY, foregroundStyle(tintColor)]}>{fields.changeAmountLabel}</SwiftText>
                    </Button>
                </VStack>

                <HStack modifiers={ROW} spacing={8}>
                    <SwiftText modifiers={[SECTION, foregroundStyle(tintColor)]}>{fields.termsTitle}</SwiftText>
                    <Spacer />
                    <Button
                        modifiers={[buttonStyle("plain"), accessibilityLabel(fields.currencyCode)]}
                        onPress={fields.onCurrencyPress}
                    >
                        <SwiftText modifiers={[CAPTION, foregroundStyle(mutedColor)]}>{fields.currencyCode}</SwiftText>
                    </Button>
                </HStack>
                <Divider modifiers={hairline} />

                <LoanValueRow
                    hairline={hairline}
                    label={fields.originalAmountLabel}
                    mutedColor={mutedColor}
                    onPress={fields.onPrincipalPress}
                    tintColor={tintColor}
                    value={fields.principalDisplay}
                />
                <LoanValueRow
                    hairline={hairline}
                    label={fields.balanceLeftLabel}
                    mutedColor={mutedColor}
                    onPress={fields.onBalancePress}
                    tintColor={tintColor}
                    value={fields.balanceDisplay}
                />
                <LoanValueRow
                    hairline={hairline}
                    label={fields.annualInterestLabel}
                    mutedColor={mutedColor}
                    onPress={fields.onInterestPress}
                    tintColor={tintColor}
                    value={fields.interestDisplay}
                />
                <LoanValueRow
                    hairline={hairline}
                    label={fields.termLabel}
                    mutedColor={mutedColor}
                    onPress={fields.onTermPress}
                    tintColor={tintColor}
                    value={fields.termValue}
                />

                <HStack modifiers={ROW}>
                    <SwiftText modifiers={[SECTION, foregroundStyle(tintColor)]}>{fields.scheduleTitle}</SwiftText>
                </HStack>
                <Divider modifiers={hairline} />

                <HStack modifiers={ROW}>
                    <SwiftText modifiers={[BODY, rowLabel]}>{fields.firstPaymentLabel}</SwiftText>
                    <Spacer />
                    <SwiftText modifiers={[BODY, foregroundStyle(tintColor)]}>{fields.firstPaymentValue}</SwiftText>
                </HStack>
                <Divider modifiers={hairline} />

                <HStack modifiers={ROW}>
                    <VStack alignment="leading" spacing={0}>
                        <SwiftText modifiers={[BODY, rowLabel]}>{fields.nextPaymentLabel}</SwiftText>
                        {fields.nextPaymentDetail === null ? null : (
                            <SwiftText modifiers={[CAPTION, foregroundStyle(mutedColor)]}>
                                {fields.nextPaymentDetail}
                            </SwiftText>
                        )}
                    </VStack>
                    <Spacer />
                    <SwiftText modifiers={[BODY, foregroundStyle(tintColor)]}>{fields.nextPaymentValue}</SwiftText>
                    <Image color={mutedColor} modifiers={[CHEVRON]} systemName="chevron.right" />
                </HStack>
                <Divider modifiers={hairline} />

                <HStack modifiers={ROW}>
                    <SwiftText modifiers={[BODY, rowLabel]}>{fields.lastPaymentLabel}</SwiftText>
                    <Spacer />
                    <SwiftText modifiers={[BODY, foregroundStyle(tintColor)]}>{fields.lastPaymentValue}</SwiftText>
                </HStack>
                <Divider modifiers={hairline} />
            </VStack>
        );
    }

    return (
        <VStack spacing={0}>
            <Divider modifiers={hairline} />
            <HStack modifiers={ROW}>
                <SwiftText modifiers={[BODY, rowLabel, accessibilityHidden()]}>{fields.nameLabel}</SwiftText>
                <Spacer />
                <TextField
                    modifiers={[
                        BODY,
                        foregroundStyle(tintColor),
                        multilineTextAlignment("trailing"),
                        textInputAutocapitalization("words"),
                        submitLabel("continue"),
                        onSubmit(fields.onSubmitName),
                        accessibilityLabel(fields.nameLabel),
                    ]}
                    onTextChange={fields.onNameChange}
                    placeholder={fields.namePlaceholder}
                    text={nameState}
                />
            </HStack>
            <Divider modifiers={hairline} />

            <HStack modifiers={ROW}>
                <SwiftText modifiers={[BODY, rowLabel, accessibilityHidden()]}>{fields.lenderLabel}</SwiftText>
                <Spacer />
                <TextField
                    modifiers={[
                        BODY,
                        foregroundStyle(tintColor),
                        multilineTextAlignment("trailing"),
                        textInputAutocapitalization("words"),
                        submitLabel("done"),
                        accessibilityLabel(fields.lenderLabel),
                    ]}
                    onTextChange={fields.onLenderChange}
                    text={lenderState}
                />
            </HStack>
            <Divider modifiers={hairline} />

            <HStack modifiers={ROW}>
                <SwiftText modifiers={[BODY, rowLabel]}>{fields.paymentDayLabel}</SwiftText>
                <Spacer />
                <Picker
                    label={fields.paymentDayLabel}
                    modifiers={[pickerStyle("menu"), tint(tintColor)]}
                    onSelectionChange={(next) => {
                        if (next !== UNSET) {
                            fields.onPaymentDayChange(Number(next));
                        }
                    }}
                    selection={String(fields.paymentDay)}
                >
                    {MONTH_DAYS.map((day) => (
                        <SwiftText key={day} modifiers={[tag(String(day))]}>
                            {fields.dayLabel(day)}
                        </SwiftText>
                    ))}
                </Picker>
            </HStack>
            <Divider modifiers={hairline} />

            <HStack modifiers={ROW}>
                <SwiftText modifiers={[BODY, rowLabel]}>{fields.frequencyLabel}</SwiftText>
                <Spacer />
                <SwiftText modifiers={[BODY, foregroundStyle(mutedColor)]}>{fields.frequencyValue}</SwiftText>
            </HStack>
            <Divider modifiers={hairline} />

            <HStack modifiers={ROW} spacing={8}>
                <SwiftText modifiers={[BODY, rowLabel]}>{fields.firstPaymentLabel}</SwiftText>
                <Spacer />
                <ZonedDatePicker
                    zone={zone}
                    displayedComponents={["date"]}
                    modifiers={[
                        datePickerStyle("compact"),
                        labelsHidden(),
                        dateLocale,
                        accessibilityLabel(fields.firstPaymentLabel),
                    ]}
                    onDateChange={fields.onFirstDueChange}
                    selection={fields.firstDue}
                />
            </HStack>
            <Divider modifiers={hairline} />

            <HStack
                modifiers={[
                    ...ROW,
                    hitArea(outline.rectangle()),
                    onTapGesture(fields.onPaidFromPress),
                    accessibilityElement("combine"),
                    accessibilityAddTraits(["isButton"]),
                    accessibilityLabel(fields.paidFromLabel),
                    accessibilityValue(fields.paidFromValue),
                ]}
            >
                <SwiftText modifiers={[BODY, rowLabel]}>{fields.paidFromLabel}</SwiftText>
                <Spacer />
                <SwiftText modifiers={[BODY, foregroundStyle(tintColor), lineLimit(1)]}>
                    {fields.paidFromValue}
                </SwiftText>
                <Image color={mutedColor} modifiers={[CHEVRON]} systemName="chevron.right" />
            </HStack>
            <Divider modifiers={hairline} />

            <HStack modifiers={ROW}>
                <SwiftText modifiers={[BODY, rowLabel]}>{fields.autopayLabel}</SwiftText>
                <Spacer />
                <Toggle
                    isOn={fields.autopay}
                    label={fields.autopayLabel}
                    modifiers={[tint(tintColor), labelsHidden()]}
                    onIsOnChange={fields.onAutopayChange}
                />
            </HStack>
            <SwiftText modifiers={[CAPTION, foregroundStyle(mutedColor)]}>{fields.autopayFootnote}</SwiftText>
            <Divider modifiers={hairline} />
        </VStack>
    );
}

interface LoanValueRowProps {
    hairline: ViewModifier[];
    label: string;
    mutedColor: string;
    onPress: () => void;
    tintColor: string;
    value: string;
}

function LoanValueRow({ hairline, label, mutedColor, onPress, tintColor, value }: LoanValueRowProps) {
    return (
        <>
            <HStack
                modifiers={[
                    ...ROW,
                    hitArea(outline.rectangle()),
                    onTapGesture(onPress),
                    accessibilityElement("combine"),
                    accessibilityAddTraits(["isButton"]),
                    accessibilityLabel(label),
                    accessibilityValue(value),
                ]}
            >
                <SwiftText modifiers={[BODY, rowLabel]}>{label}</SwiftText>
                <Spacer />
                <SwiftText modifiers={[BODY, foregroundStyle(tintColor), lineLimit(1)]}>{value}</SwiftText>
                <Image color={mutedColor} modifiers={[CHEVRON]} systemName="chevron.right" />
            </HStack>
            <Divider modifiers={hairline} />
        </>
    );
}
