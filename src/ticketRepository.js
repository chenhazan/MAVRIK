export class InMemoryTicketRepository {
  constructor(initialTickets = [], startId = 1041) {
    this.tickets = [...initialTickets];
    this.nextId = startId;
  }

  create({ from, issueType, carModel, needsAppraiser, needsLoanerCar, urgency, summary }) {
    const ticket = {
      id: this.nextId++,
      from,
      createdAt: new Date().toISOString(),
      issueType,
      carModel,
      needsAppraiser: Boolean(needsAppraiser),
      needsLoanerCar: Boolean(needsLoanerCar),
      urgency,
      summary,
    };
    this.tickets.unshift(ticket);
    return ticket;
  }

  list({ urgency, onlyAppraiser, onlyLoaner, query } = {}) {
    const q = (query || '').trim().toLowerCase();
    return this.tickets.filter((t) => {
      if (urgency && urgency !== 'all' && t.urgency !== urgency) return false;
      if (onlyAppraiser && !t.needsAppraiser) return false;
      if (onlyLoaner && !t.needsLoanerCar) return false;
      if (!q) return true;
      return [t.id, t.from, t.carModel, t.issueType, t.summary]
        .some((field) => String(field ?? '').toLowerCase().includes(q));
    });
  }

  getStats() {
    return {
      total: this.tickets.length,
      highUrgency: this.tickets.filter((t) => t.urgency === 'high').length,
      appraiser: this.tickets.filter((t) => t.needsAppraiser).length,
      loanerCar: this.tickets.filter((t) => t.needsLoanerCar).length,
    };
  }
}
