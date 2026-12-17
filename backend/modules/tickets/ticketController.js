import { raiseNewTicket } from './ticketService.js';
import { getAllCategories } from '../../utils/categoryStore.js';
import { findClientByCode } from '../../utils/clientStore.js';
import { findActiveCategoryByName, validateRaiseTicket } from './ticketValidation.js';

/**
 * Controller handler for raising a public support ticket.
 * POST /api/tickets/raise
 */
export async function raiseTicketController(req, res, { deps = {} } = {}) {
  try {
    const loadCategories = deps.getAllCategories || getAllCategories;
    const lookupClientByCode = deps.findClientByCode || findClientByCode;
    const createTicket = deps.raiseNewTicket || raiseNewTicket;

    const categories = await loadCategories();
    const categoryMaster = findActiveCategoryByName(categories, req.body?.category);
    const { isValid, errors, data } = validateRaiseTicket(req.body, categoryMaster);

    if (!isValid) {
      return res.status(400).json({
        success: false,
        error: Object.values(errors)[0] || 'Please fix the errors below before submitting.',
        errors,
      });
    }

    // Validate Client Code against MySQL clients table and auto-associate the client record
    const matchedClient = await lookupClientByCode(data.clientCode);
    if (!matchedClient) {
      const clientErr = {
        clientCode: 'Invalid Client Code. No registered client found.',
      };
      return res.status(400).json({
        success: false,
        error: clientErr.clientCode,
        errors: clientErr,
      });
    }

    const { ticket, deliveryStatus } = await createTicket({
      ...data,
      clientCode: matchedClient.clientCode || data.clientCode,
      clientRecord: matchedClient,
    });

    res.setHeader('Cache-Control', 'no-store');
    return res.status(201).json({
      success: true,
      message: `Ticket raised successfully! Your Ticket ID is #${ticket.id}.`,
      ticketId: ticket.id,
      ticket,
      deliveryStatus,
    });
  } catch (error) {
    console.error('Error in raiseTicketController:', error);
    return res.status(500).json({
      success: false,
      error: 'An internal error occurred while raising the ticket. Please try again.',
    });
  }
}
