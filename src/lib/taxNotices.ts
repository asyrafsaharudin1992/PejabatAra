// Where each value goes on the CP22 and CP22A forms, in points from the bottom left, as read from the PDFs Infotech produces.
export type NoticeStaff = { id: string; code: string; name: string; company: string; ic: string; tin: string; dob: string | null; gender: string; nationality: string; marital: string; phone: string; email: string; address1: string; address2: string; postcode: string; city: string; state: string; designation: string; joined: string | null; left: string | null; salary: number; childCount: number; childRelief: number; gross: number; leave: number; kwsp: number; pcb: number };
export type NoticeEmployer = { eNo: string };
export type NoticeOfficer = { name: string; ic: string; designation: string };
export type NoticeText = [number, number, string];
export type NoticePage = { image: string; box: { left: number; top: number; width: number; height: number }; text: NoticeText[] };

export const NOTICE_COMPANY: Record<string, { name: string; lines: [string, string, string] }> = {
  KJ: { name: 'KJ- HSO HEALTHCARE SDN BHD', lines: ['D-13-GA JALAN PRIMA SAUJANA 2/F', 'TAMAN PRIMA SAUJANA', 'KAJANG,SELANGOR 43000'] },
  SK: { name: 'SK- HSO HEALTHCARE SDN BHD', lines: ['NO. F-1-G, BLOK F PUTRA WALK, JALAN PP25', 'TAMAN PINGGIRAN PUTRA', 'SERI KEMBANGAN,SELANGOR 43300'] },
};
const EMAIL = 'hr@hsohealthcare.com';
const PHONE = '018-2194344';

const upper = (value: string) => (value || '').trim().toUpperCase();
const dmy = (value: string | null) => value ? value.split('-').reverse().join('-') : '';
const money = (value: number, digits = 2) => value.toLocaleString('en-MY', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const phone = (value: string) => { const digits = (value || '').replace(/\D/g, '').replace(/^(60|0)/, ''); return digits ? `60-${digits}` : ''; };
const icNumber = (value: string) => (value || '').replace(/[-\s]/g, '');
export const taxNumber = (value: string) => (value || '').replace(/\s/g, '').replace(/^(IG|SG|OG)/i, '');
// HR's saved changes to a page, by position: '' takes a value off, a place the form did not have is added.
export type NoticeEdits = Record<string, string>;
const place = (x: number, y: number) => `${x},${y}`;
export function applyEdits(text: NoticeText[], edits: NoticeEdits = {}): NoticeText[] {
  const had = new Set(text.map(([x, y]) => place(x, y)));
  const changed = text.map(([x, y, value]): NoticeText => [x, y, edits[place(x, y)] ?? value]);
  const added = Object.entries(edits).filter(([at]) => !had.has(at)).map(([at, value]): NoticeText => { const [x, y] = at.split(',').map(Number); return [x, y, value]; });
  return [...changed, ...added].filter(([, , value]) => value !== '');
}
export function editsOf(base: NoticeText[], text: NoticeText[]): NoticeEdits {
  const before = new Map(base.map(([x, y, value]) => [place(x, y), value]));
  return Object.fromEntries(text.filter(([x, y, value]) => value !== (before.get(place(x, y)) ?? '')).map(([x, y, value]) => [place(x, y), value]));
}

const filled = (items: [number, number, string][]) => items.filter(([, , value]) => value !== '');
// One character in each printed box.
const boxes = (value: string, xs: number[], y: number): NoticeText[] => [...value].slice(0, xs.length).map((character, index) => [xs[index], y, character]);
const dateBoxes = (value: string | null, xs: number[], y: number) => value ? boxes(`${value.slice(8, 10)}${value.slice(5, 7)}${value.slice(2, 4)}`, xs, y) : [];

export function cp22Pages(row: NoticeStaff, employer: NoticeEmployer, officer: NoticeOfficer, signed: string): NoticePage[] {
  const company = NOTICE_COMPANY[row.company] || NOTICE_COMPANY.KJ;
  const home = (x: number, valueX: number): NoticeText[] => [[x, 341, upper(row.address1)], [x, 323, upper(row.address2)], [valueX, 284, row.postcode], [valueX, 266, upper(row.city)], [valueX, 245, upper(row.state)]];
  const salary = money(row.salary), zero = money(0);
  return [
    { image: '/forms/tax/cp22-1.png', box: { left: 18, top: 18, width: 575, height: 713 }, text: filled([
      [54, 581, company.name], [324, 581, company.lines[0]], [324, 563, company.lines[1]], [324, 545, company.lines[2]], [174, 545, employer.eNo], [113, 525, EMAIL], [450, 526, PHONE],
      [180, 492, upper(row.name)], [180, 455, taxNumber(row.tin) ? 'IG' : ''], [192, 455, taxNumber(row.tin)], [450, 455, icNumber(row.ic)],
      [180, 417, upper(row.nationality)], [450, 417, upper(row.gender)], [180, 397, dmy(row.dob)], [450, 398, upper(row.marital)], [180, 379, phone(row.phone)], [408, 378, row.email],
      ...home(58, 180), ...home(324, 447), [240, 209, dmy(row.joined)], [404, 209, upper(row.designation)],
    ]) },
    { image: '/forms/tax/cp22-2.png', box: { left: 18, top: 18, width: 575, height: 755 }, text: filled([
      [536, 659, salary], [550, 632, zero], [550, 608, zero], [550, 557, zero], [550, 533, zero], [550, 509, zero], [550, 485, zero], [550, 461, zero], [536, 434, salary],
      [90, 290, upper(officer.name)], [414, 290, icNumber(officer.ic)], [126, 213, upper(officer.designation)], [125, 188, dmy(signed)],
    ]) },
  ];
}

export function cp22aPages(row: NoticeStaff, employer: NoticeEmployer, officer: NoticeOfficer, signed: string): NoticePage[] {
  const company = NOTICE_COMPANY[row.company] || NOTICE_COMPANY.KJ;
  const tin = taxNumber(row.tin);
  const address = [row.address1, row.address2, row.city, `${row.postcode} ${row.state}`].map((line) => upper(line));
  const from = row.joined && row.left && row.joined.slice(0, 4) === row.left.slice(0, 4) ? row.joined : `${(row.left || signed).slice(0, 4)}-01-01`;
  const period: NoticeText[] = [692, 675, 663, 645, 609, 576, 556, 545, 531, 515, 498, 478].flatMap((y) => [[311, y, dmy(from)], [410, y, dmy(row.left)]] as NoticeText[]);
  const nil: NoticeText[] = [664, 646, 610, 577, 558, 545, 531, 516, 496, 481].map((y) => [547, y, '0']);
  return [
    { image: '/forms/tax/cp22a-1.png', box: { left: 0, top: 19, width: 569, height: 749 }, text: filled([
      ...boxes(employer.eNo, [334, 352, 370, 388, 406, 424, 442, 462, 479, 496], 652),
      [24, 646, company.name], [24, 630, company.lines[0]], [24, 615, company.lines[1]], [24, 597, company.lines[2]], [388, 628, PHONE],
      [33, 535, upper(row.name)],
      ...dateBoxes(row.joined, [174, 192, 213, 233, 252, 270], 460), ...dateBoxes(row.left, [174, 192, 213, 231, 251, 270], 436),
      ...boxes(icNumber(row.ic), [35, 55, 71, 89, 107, 125, 143, 161, 180, 197, 215, 233], 268),
      ...(tin ? [[32, 229, 'I'], [49, 229, 'G'], ...boxes(tin, [72, 88, 104, 124, 139, 156, 170, 188, 205, 219, 235], 229)] as NoticeText[] : []),
      ...dateBoxes(row.dob, [174, 193, 213, 230, 251, 272], 204),
      [110, 181, upper(row.marital)], [110, 134, row.childCount ? String(row.childCount) : ''], [188, 118, money(row.childRelief, 0)],
      [314, 456, phone(row.phone)], [322, 421, address[0]], [322, 406, address[1]], [322, 390, address[2]], [322, 376, address[3]], [377, 307, row.email],
    ]) },
    { image: '/forms/tax/cp22a-2.png', box: { left: 0, top: 18, width: 568, height: 754 }, text: filled([
      ...period, [530, 692, money(row.gross, 0)], [547, 676, money(row.leave, 0)], ...nil, [264, 418, '0'], [264, 400, '0'], [533, 364, money(row.gross + row.leave, 0)],
      [533, 253, money(0)], [533, 232, money(row.pcb)], [533, 214, money(0)], [529, 196, money(row.kwsp, 0)],
      [128, 154, upper(officer.name)], [128, 136, upper(officer.designation)], [129, 118, EMAIL], ...dateBoxes(signed, [356, 373, 395, 414, 435, 456], 93),
    ]) },
  ];
}
