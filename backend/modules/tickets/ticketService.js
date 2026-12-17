import { addTicketWithSequentialId } from '../../utils/ticketStore.js';
import { findClientByCode, syncClientsWithTickets } from '../../utils/clientStore.js';
import { getStatusesByEntity } from '../../utils/statusStore.js';
import { dispatchEventNotification } from '../../utils/eventNotificationService.js';
import { emitTicketCreated } from '../../utils/socketServer.js';

/**
 * Creates and saves a new public ticket associated with an existing registered client.
 * Sets default status to "open" and default priority to "medium".
 *
 * @param {object} ticketData - Validated payload + optional clientRecord
 * @returns {Promise<{ ticket: object, deliveryStatus: object }>}
 */
export async function raiseNewTicket(ticketData, { deps = {} } = {}) {
  const now = new Date().toISOString();
  const priority = 'medium';

  const loadStatuses = deps.getStatusesByEntity || getStatusesByEntity;
  const lookupClient = deps.findClientByCode || findClientByCode;
  const createTicketFn = deps.addTicketWithSequentialId || addTicketWithSequentialId;
  const syncClientsFn = deps.syncClientsWithTickets || syncClientsWithTickets;
  const notifyFn = deps.dispatchEventNotification || dispatchEventNotification;
  const emitCreatedFn = deps.emitTicketCreated || emitTicketCreated;

  const clientRecord =
    ticketData.clientRecord ||
    (ticketData.clientCode ? await lookupClient(ticketData.clientCode) : null);

  if (!clientRecord) {
    const err = new Error('Invalid Client Code. No registered client found.');
    err.statusCode = 400;
    throw err;
  }

  const activeTicketStatuses = await loadStatuses('ticket', { includeInactive: false });
  const openStatus = activeTicketStatuses.find(
    (s) => String(s?.value || '').trim().toLowerCase() === 'open'
  );
  const status = openStatus?.value || 'open';

  const resolvedClientCode = String(clientRecord.clientCode || ticketData.clientCode || '').trim();
  const resolvedClientId = String(clientRecord.id || '').trim() || null;
  const resolvedCompanyName = String(clientRecord.companyName || '').trim();
  const resolvedClientName =
    String(clientRecord.name || clientRecord.companyName || resolvedClientCode || 'Client').trim();
  const resolvedMobile =
    String(clientRecord.mobileNumber || clientRecord.whatsappNumber || '').trim();
  const resolvedEmail = String(clientRecord.email || '').trim();

  const formattedCategory = String(ticketData.category || '').trim();
  const cleanDescription = String(ticketData.description || '').trim();
  const resolvedProvider =
    (typeof ticketData.providerName === 'string' && ticketData.providerName.trim()) ||
    (typeof ticketData.operator === 'string' && ticketData.operator.trim()) ||
    null;
  const autoSubject =
    (typeof ticketData.subject === 'string' && ticketData.subject.trim()) ||
    cleanDescription.slice(0, 60) ||
    `${formattedCategory} Request`;

  const initialLog = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    performedBy: resolvedClientName,
    performedByRole: 'client',
    action: 'Ticket Raised',
    message: `Ticket raised by Client "${resolvedClientName}" (${resolvedClientCode})${
      resolvedCompanyName ? ` [${resolvedCompanyName}]` : ''
    } via Support Portal with Priority: "Medium", Status: "Open", Category: "${formattedCategory}"`,
    priority: { old: null, new: priority },
    status: { old: null, new: status },
    assignment: { old: null, new: null, oldAssigned: false, newAssigned: false },
    changes: [
      { field: 'Client Code', oldValue: 'None', newValue: resolvedClientCode },
      { field: 'Priority', oldValue: 'None', newValue: 'Medium' },
      { field: 'Status', oldValue: 'None', newValue: 'Open' },
      { field: 'Assignment', oldValue: 'None', newValue: 'Not Assigned (Unassigned)', isAssigned: false },
      { field: 'Description', oldValue: 'None', newValue: cleanDescription },
      ...(resolvedProvider
        ? [{ field: 'Provider / Operator', oldValue: 'None', newValue: resolvedProvider }]
        : []),
    ],
  };

  const baseTicket = {
    subject: autoSubject,
    userType: 'client',
    companyName: resolvedCompanyName,
    clientCode: resolvedClientCode,
    clientId: resolvedClientId,
    client: resolvedClientName,
    customer: resolvedClientName,
    clientMobile: resolvedMobile,
    customerMobile: resolvedMobile,
    clientEmail: resolvedEmail,
    customerEmail: resolvedEmail,
    email: resolvedEmail,
    category: formattedCategory,
    description: cleanDescription,
    priority,
    status,
    createdBy: resolvedClientName,
    createdById: null,
    source: 'self_service_portal',

    transactionId: null,
    amount: null,
    operator: resolvedProvider,
    providerName: resolvedProvider,
    screenshot: null,

    assignedTo: null,
    assignedToId: null,
    assignedEmployeeId: null,
    isUnassigned: true,

    createdAt: now,
    updatedAt: now,
    resolvedAt: null,
    resolution: null,
    resolutionTime: null,
    resolvedBy: null,
    resolvedById: null,

    logs: [initialLog],
  };

  const savedTicket = await createTicketFn((ticketId) => ({
    id: ticketId,
    ...baseTicket,
  }));

  try {
    syncClientsFn();
  } catch (syncErr) {
    console.warn('Client sync warning during raise ticket:', syncErr.message);
  }

  void emitCreatedFn(savedTicket);

  const dispatchPromise = notifyFn({
    eventKey: 'ticket_raised',
    recipient: {
      name: resolvedClientName,
      email: resolvedEmail,
      mobileNumber: resolvedMobile,
      companyName: resolvedCompanyName,
    },
    data: {
      name: resolvedClientName,
      companyName: resolvedCompanyName,
      clientCode: resolvedClientCode,
      email: resolvedEmail,
      mobileNumber: resolvedMobile,
      ticketId: savedTicket.id,
      subject: autoSubject,
    },
    triggeredBy: `${resolvedClientName} (${resolvedClientCode})`,
  }).catch((err) => {
    console.warn('Ticket raised notification error:', err?.message || err);
    return { ok: false, results: {} };
  });

  const deliveryOutcome = await Promise.race([
    dispatchPromise,
    new Promise((resolve) => setTimeout(() => resolve({ ok: true, pending: true, results: null }), 5000)),
  ]);

  return {
    ticket: savedTicket,
    deliveryStatus: {
      email: deliveryOutcome?.results?.email || null,
      whatsapp: deliveryOutcome?.results?.whatsapp || null,
      pending: Boolean(deliveryOutcome?.pending),
    },
  };
}
