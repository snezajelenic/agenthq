const speakers = ['Sophia', 'Atlas', 'Alex', 'James', 'Leo', 'Emma', 'Oliver', 'Mia', 'You', 'Coordinator'];

export function transcript(log) {
  return log.map(({ i, room, msg }) => {
    const message = msg.replace(/\r\n|[\r\n\u2028\u2029]/g, ' ');
    return `${speakers[i]} [${room}]: ${message}`;
  }).join('\n');
}
