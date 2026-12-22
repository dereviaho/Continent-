type Field = readonly [key: string, label: string, kind?: "date" | "area" | "role"];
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
  ["officeAddress", "Фактична адреса"], ["companyBank", "Рахунок / IBAN і назва банку"],
  ["companyMfo", "МФО банку"], ["companyTax", "Індивідуальний податковий номер роботодавця"],
] as const satisfies readonly Field[];

const order = [
  employer, ["companyCode", "Код ЄДРПОУ (за наявності)"], ["number", "Номер наказу"], signed, ["city", "Місце складання"],
  person, ["personnel", "Табельний номер (за наявності)"], department, position,
] as const satisfies readonly Field[];
const orderIdentity = [
  ["nameAccusative", "ПІБ працівника у знахідному відмінку"],
  ["nameShortGenitive", "Прізвище та ініціали у родовому відмінку"],
  ["nameShort", "Ініціали та прізвище для підпису"],
  ["positionGenitive", "Посада у родовому відмінку"],
  ["basisDate", "Дата заяви", "date"],
] as const satisfies readonly Field[];
const orderSignatures = [
  ["signatory", "Керівник / уповноважена особа (посада та ПІБ)"], ["ackDate", "Дата ознайомлення працівника", "date"],
] as const satisfies readonly Field[];

export const HR_FORMS: readonly { id: string; title: string; fields: readonly Field[] }[] = [
  { id: "safety", title: "Контрольний лист проходження інструктажів з охорони праці", fields: [
    person, department, position, ["introDate", "Дата вступного інструктажу", "date"],
    ["introInstructor", "Хто проводив вступний інструктаж (ПІБ, посада)"],
    ["primaryDate", "Дата первинного інструктажу", "date"],
    ["primaryInstructor", "Хто проводив інструктаж на робочому місці (ПІБ, посада)"],
    ["instructions", "Інструкції та номери примірників", "area"],
    ["issued", "Дата видачі інструкції", "date"], ["copyNumber", "Номер врахованого примірника"], ["shifts", "Кількість змін стажування"],
    ["trainingFrom", "Початок стажування", "date"], ["trainingTo", "Кінець стажування", "date"],
    ["trainingAssessment", "Дата завершення / перевірки стажування", "date"],
    ["admitted", "Дата допуску до самостійної роботи", "date"], ["approvers", "Хто дозволив допуск (керівник підрозділу і відділ кадрів)", "area"],
  ]},
  { id: "employee-consent", title: "Згода працівника", fields: [person, ...identity, tax, address, employer, position, signed] },
  { id: "nda", title: "Зобов’язання про нерозголошення комерційної таємниці", fields: [
    person, ...identity, employer, position, ["city", "Місто"], signed, ["copyDate", "Дата отримання примірника", "date"],
    ["copyRecipient", "Хто отримав примірник"], ["attachmentDate", "Дата ознайомлення з додатком", "date"],
  ] },
  { id: "employment", title: "Трудовий договір", fields: [
    ["number", "Номер договору"], ["city", "Місто"], signed, ...representatives, person, ...identity, tax, address,
    department, position, ["qualification", "Кваліфікація / розряд"], ["from", "Дата початку роботи", "date"],
    ["period", "Строк договору"], ["probation", "Строк випробування"],
    ["duties", "Конкретні обов’язки працівника та вимоги до роботи", "area"],
    ["workplace", "Заходи роботодавця з організації робочого місця та підготовки", "area"],
    ["schedule", "Режим і тривалість робочого часу", "area"], ["salary", "Місячний оклад"], ["hourlyRate", "Погодинна ставка"],
    ["extraPay", "Доплати, надбавки та премії", "area"], ["leave", "Тривалість і умови відпустки", "area"],
    ["conditions", "Умови роботи, пільги і компенсації", "area"], ["effectiveDate", "Дата набрання чинності", "date"],
    ["renewal", "Порядок продовження чи перегляду договору", "area"], ["extra", "Додаткові умови", "area"], ...requisites,
  ] },
  { id: "data-consent", title: "Згода на обробку персональних даних", fields: [
    person, born, ...identity, employer, signed,
  ] },
  { id: "liability", title: "Договір про матеріальну відповідальність", fields: [
    ["number", "Номер договору"], ["city", "Місто"], signed, ...representatives, person, ...identity,
    position, department, ...requisites, tax, address,
    ["annexWorkplace", "Додаток: місце роботи матеріально відповідальної особи", "area"], ["annexDate", "Додаток: дата згоди", "date"],
  ] },
  { id: "p2", title: "П-2 · Особова картка працівника", fields: [
    signed, ["companyCode", "Код ЄДРПОУ"], ["personnel", "Табельний номер"], tax, ["sex", "Стать"], ["employmentType", "Вид роботи (основна / сумісництво)"],
    person, born, ["citizenship", "Громадянство"], ["education", "Освіта (рівень, заклад, диплом, рік, спеціальність, кваліфікація, форма навчання)", "area"],
    ["postgrad", "Післядипломна підготовка", "area"], ["previousJob", "Останнє місце роботи та посада"],
    ["experience", "Стаж роботи: дата, дні, місяці та роки"], ["specialExperience", "Стаж, що дає право на надбавку"],
    ["dismissal", "Дата, причина та підстава звільнення", "area"], ["pension", "Пенсія, пільги (за наявності)"],
    ["family", "Родинний стан і склад сім’ї", "area"], address, ["registeredAddress", "Адреса за реєстрацією"],
    ...identity, ["phone", "Телефон"], ["military", "Відомості про військовий облік", "area"],
    ["training", "Професійна освіта: дата, підрозділ, період, вид і форма навчання, документ", "area"],
    ["appointments", "Призначення і переведення: дата, підрозділ, професія і код, оклад, наказ", "area"],
    ["leave", "Відпустки: вид, період, початок і кінець, номер наказу", "area"],
    ["hrOfficer", "Працівник кадрової служби: ПІБ та посада"], ["ackDate", "Дата ознайомлення працівника", "date"], ["extra", "Додаткові відомості", "area"],
  ] },
  { id: "hiring-order", title: "Наказ про прийняття на роботу", fields: [
    ...order, ...orderIdentity, ["occupationCode", "Код професії (КП)"], ["startDate", "Дата початку роботи", "date"], ["employmentType", "Основне місце роботи / сумісництво"],
    ["contractPeriod", "Безстроковий / строковий договір, строк (за потреби)"],
    ["schedule", "Умови роботи та режим робочого часу", "area"], ["salary", "Оклад / тарифна ставка"],
    ["allowances", "Доплати й надбавки (за наявності)", "area"], ["probation", "Строк випробування (за наявності)"],
    ["basis", "Підстава: назва, дата й номер документа", "area"], ...orderSignatures,
  ] },
  { id: "dismissal-order", title: "Наказ про звільнення", fields: [
    ...order, ...orderIdentity, ["endDate", "Дата звільнення", "date"],
    ["reason", "Причина припинення трудового договору", "area"],
    ["legalBasis", "Норма КЗпП України (пункт, частина, стаття)"],
    ["basis", "Документ-підстава: назва, дата й номер", "area"],
    ["unusedLeaveDays", "Календарні дні невикористаної відпустки"],
    ["leaveFrom", "Період відпустки: з", "date"], ["leaveTo", "Період відпустки: по", "date"],
    ["settlement", "Остаточний розрахунок, компенсація відпустки та інші виплати (за наявності)", "area"],
    ...orderSignatures,
  ] },
  { id: "hiring-application", title: "Заява про прийняття на роботу", fields: [
    employer, ["director", "Директору (ПІБ у давальному відмінку)"], person,
    ["nameGenitive", "ПІБ у родовому відмінку"], ["registeredAddress", "Адреса реєстрації"], ["phone", "Телефон"],
    position, ["positionGenitive", "Посада у родовому відмінку"], ["startDate", "Дата початку роботи", "date"],
    ["employmentType", "Основне місце роботи / сумісництво"],
    ...([1, 2, 3, 4, 5].map((i) => [`attachment${i}`, `Документ № ${i}`] as const)),
    signed,
  ] },
  { id: "dismissal-application", title: "Заява про звільнення", fields: [
    employer, ["director", "Директору (ПІБ у давальному відмінку)"], person,
    ["nameGenitive", "ПІБ у родовому відмінку"], ["registeredAddress", "Адреса реєстрації"], ["phone", "Телефон"],
    position, ["positionGenitive", "Посада у родовому відмінку"], ["endDate", "Дата звільнення", "date"],
    ["reason", "Причина звільнення"], signed,
  ] },
  { id: "job-instruction", title: "Посадова інструкція", fields: [
    ["jobRole", "Оберіть посаду", "role"], person, employer, ["number", "Номер інструкції"],
    ["city", "Місто"], department, ["appointment", "Реквізити призначення (текст у пропуску інструкції)"],
    ["signatory", "Директор / голова зборів (ПІБ)"], signed,
    ["protocolNumber", "Номер протоколу (для директора)"], ["protocolDate", "Дата протоколу (для директора)", "date"],
    ["ackDate", "Дата ознайомлення працівника", "date"],
  ] },
];

export const HR_SAMPLE_CARDS = [
  { id: "demo-1", name: "Олена Приклад", position: "Адміністратор", department: "Зал" },
  { id: "demo-2", name: "Микита Зразок", position: "Кухар", department: "Кухня" },
] as const;

export function isHrPreviewPhoto(file: Pick<File, "type" | "size">) {
  return ["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size > 0 && file.size <= 8 * 1024 * 1024;
}
