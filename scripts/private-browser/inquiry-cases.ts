import { SERVICE_CATEGORY_IDS } from '../../packages/shared/src/constants';

// This is the trial's expectation, independent of the API's email formatter.
const labels = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
  contactMethod: 'Preferred contact',
  postalCode: 'Postal code',
  sessionTypeId: 'Session type',
  preferredDay: 'Preferred day',
  dueDate: 'Due date',
  preferredTimeframe: 'Preferred timeframe',
  childrenParticipating: 'Children participating',
  childrenDetails: 'Children’s details',
  specialRequests: 'Special requests',
  sessionLengthHours: 'Session length (hours)',
  numberOfPeople: 'Number of people',
  shootLocation: 'Shoot location',
  referralSource: 'Referral source',
  message: 'Message',
} as const;
export const trialLabels = Object.values(labels);
export type TrialLabel = (typeof trialLabels)[number];
type Fields = Partial<Record<keyof typeof labels, string | number | boolean>>;

export function trialExample(id: string) {
  const match = /^t071-(\d{4})(\d{2})(\d{2})-(07|08|09|10)$/.exec(id);
  const fields: Fields = {
    firstName: id,
    lastName: 'Example',
    email: 'trial@example.invalid',
    contactMethod: 'email',
    sessionTypeId: SERVICE_CATEGORY_IDS.family,
    message: 'A synthetic family inquiry.',
  };
  let session = 'Family';
  if (match) {
    // Anchor dates to the frozen roster, never to when the email is reviewed.
    const day = (offset: number) =>
      new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + offset))
        .toISOString()
        .slice(0, 10);
    const n = match[4]!;
    fields.preferredDay = day(45);
    fields.postalCode = '060' + n;
    if (n !== '09') fields.phone = '860-555-01' + n;
    switch (n) {
      case '07':
        Object.assign(fields, {
          contactMethod: 'call',
          preferredTimeframe: 'Weekend afternoon',
          childrenDetails: 'Two children, ages 4 and 7',
          specialRequests: 'Allow a short break.',
          sessionLengthHours: 1,
          numberOfPeople: 4,
          shootLocation: 'Outdoors',
          referralSource: 'Word of Mouth',
        });
        break;
      case '08':
        session = 'Maternity';
        Object.assign(fields, {
          sessionTypeId: SERVICE_CATEGORY_IDS.maternity,
          contactMethod: 'text',
          dueDate: day(90),
          preferredTimeframe: 'Weekday morning',
          childrenParticipating: true,
          childrenDetails: 'One older sibling',
          specialRequests: 'Include a seated portrait.',
          sessionLengthHours: 2,
          numberOfPeople: 3,
          shootLocation: 'Studio',
          referralSource: 'Business Card',
          message: 'A synthetic maternity inquiry.',
        });
        break;
      case '09':
        session = 'Newborn';
        Object.assign(fields, {
          sessionTypeId: SERVICE_CATEGORY_IDS.newborn,
          dueDate: day(-7),
          preferredTimeframe: 'Early afternoon',
          specialRequests: 'Use soft light.',
          sessionLengthHours: 3,
          numberOfPeople: 1,
          shootLocation: 'Studio',
          referralSource: 'Social Media',
          message: 'A synthetic newborn inquiry.',
        });
        break;
      case '10':
        session = 'Newborn';
        Object.assign(fields, {
          sessionTypeId: SERVICE_CATEGORY_IDS.newborn,
          contactMethod: 'call',
          dueDate: day(30),
          preferredTimeframe: 'Saturday morning',
          childrenParticipating: true,
          childrenDetails: 'Two older siblings',
          specialRequests: 'Grandparents first.\nThen siblings together.',
          sessionLengthHours: 4,
          numberOfPeople: 12,
          shootLocation: 'Outdoors',
          referralSource: 'Word of Mouth',
          message: 'A synthetic newborn inquiry with siblings.',
        });
    }
  }
  const lines = (Object.keys(labels) as (keyof typeof labels)[])
    .filter((key) => fields[key] !== undefined)
    .map((key) => labels[key] + ': ' + (key === 'sessionTypeId' ? session : fields[key]));
  return { fields, session, lines };
}

export function matchesTrialForm(id: string, submitted: Record<string, unknown>) {
  const { turnstileToken, ...answers } = submitted;
  const { fields } = trialExample(id);
  return (
    typeof turnstileToken === 'string' &&
    turnstileToken.length > 0 &&
    Object.keys(answers).length === Object.keys(fields).length &&
    Object.entries(fields).every(([name, value]) => answers[name] === value)
  );
}
