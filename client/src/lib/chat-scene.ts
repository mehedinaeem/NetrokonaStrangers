/** Bangladesh has no daylight saving time; Intl keeps the time zone explicit. */
export function chatScene(date = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(date),
  );
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 16) return 'day';
  if (hour >= 16 && hour < 18) return 'sunset';
  if (hour >= 18 && hour < 21) return 'evening';
  return 'night';
}
