type Field = readonly [key: string, label: string, kind?: "date" | "area"];
const person = ["name", "Прізвище, ім’я та по батькові"] as const;
const position = ["position", "Посада / професія"] as const;
const employer = ["employer", "Найменування роботодавця"] as const;
const signed = ["date", "Дата документа", "date"] as const;
const born = ["birth", "Дата народження", "date"] as const;
const identity = [
  ["identity", "Серія та номер документа, що посвідчує особу"],
  ["issuer", "Ким виданий"],
  ["issueDate", "Дата видачі", "date"],
] as const satisfies readonly Field[];
const tax = ["tax", "РНОКПП"] as const;
const address = ["address", "Адреса проживання"] as const;
const department = ["department", "Структурний підрозділ"] as const;
const representatives = [
  employer, ["representative", "Представник роботодавця"], ["authority", "Діє на підставі"],
] as const satisfies readonly Field[];
const requisites = [
  ["companyCode", "Код ЄДРПОУ"], ["companyAddress", "Юридична адреса"],
  ["officeAddress", "Фактична адреса"], ["companyBank", "Банківські реквізити"],
] as const satisfies readonly Field[];

export const HR_FORMS: readonly { id: string; title: string; fields: readonly Field[] }[] = [
  { id: "safety", title: "Контрольний лист проходження інструктажів з охорони праці", fields: [
    person, department, position, ["introDate", "Дата вступного інструктажу", "date"],
    ["introInstructor", "Хто проводив вступний інструктаж (ПІБ, посада)"],
    ["primaryDate", "Дата первинного інструктажу", "date"],
    ["primaryInstructor", "Хто проводив інструктаж на робочому місці (ПІБ, посада)"],
    ["instructions", "Інструкції та номери примірників", "area"],
    ["issued", "Дата видачі інструкції", "date"], ["shifts", "Кількість змін стажування"],
    ["trainingFrom", "Початок стажування", "date"], ["trainingTo", "Кінець стажування", "date"],
    ["admitted", "Дата допуску до самостійної роботи", "date"], ["approvers", "Відповідальні за допуск", "area"],
  ]},
  { id: "employee-consent", title: "Згода працівника", fields: [person, ...identity, tax, address, employer, position, signed] },
  { id: "nda", title: "Зобов’язання про нерозголошення комерційної таємниці", fields: [
    person, ...identity, employer, position, ["city", "Місто"], signed, ["copyDate", "Дата отримання примірника", "date"],
  ] },
  { id: "employment", title: "Трудовий договір", fields: [
    ["number", "Номер договору"], ["city", "Місто"], signed, ...representatives, person, ...identity, tax, address,
    department, position, ["qualification", "Кваліфікація / розряд"], ["from", "Дата початку роботи", "date"],
    ["period", "Строк договору"], ["probation", "Строк випробування"],
    ["schedule", "Режим і тривалість робочого часу", "area"], ["salary", "Оклад / погодинна ставка"],
    ["extraPay", "Доплати, надбавки та премії", "area"], ["leave", "Тривалість і умови відпустки", "area"],
    ["conditions", "Умови роботи, пільги і компенсації", "area"], ["extra", "Додаткові умови", "area"], ...requisites,
  ] },
  { id: "data-consent", title: "Згода на обробку персональних даних", fields: [
    person, born, ...identity, employer, signed,
  ] },
  { id: "liability", title: "Договір про матеріальну відповідальність", fields: [
    ["number", "Номер договору"], ["city", "Місто"], signed, ...representatives, person, ...identity,
    position, department, ...requisites, tax, address,
  ] },
  { id: "p2", title: "П-2 · Особова картка працівника", fields: [
    signed, ["personnel", "Табельний номер"], tax, ["sex", "Стать"], ["employmentType", "Вид роботи (основна / сумісництво)"],
    person, born, ["citizenship", "Громадянство"], ["education", "Освіта (заклад, диплом, рік, спеціальність)", "area"],
    ["postgrad", "Післядипломна підготовка", "area"], ["previousJob", "Останнє місце роботи та посада"],
    ["experience", "Стаж роботи: дата, дні, місяці та роки"], ["specialExperience", "Стаж, що дає право на надбавку"],
    ["dismissal", "Дата, причина та підстава звільнення", "area"], ["pension", "Пенсія, пільги (за наявності)"],
    ["family", "Родинний стан і склад сім’ї", "area"], address, ["registeredAddress", "Адреса за реєстрацією"],
    ...identity, ["phone", "Телефон"], ["military", "Відомості про військовий облік", "area"],
    ["training", "Професійна освіта на виробництві", "area"], ["appointments", "Призначення і переведення", "area"],
    ["leave", "Відпустки", "area"], ["extra", "Додаткові відомості", "area"],
  ] },
];

export const HR_SAMPLE_CARDS = [
  { id: "demo-1", name: "Олена Приклад", position: "Адміністратор", department: "Зал" },
  { id: "demo-2", name: "Микита Зразок", position: "Кухар", department: "Кухня" },
] as const;

export function isHrPreviewPhoto(file: Pick<File, "type" | "size">) {
  return ["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size > 0 && file.size <= 8 * 1024 * 1024;
}
