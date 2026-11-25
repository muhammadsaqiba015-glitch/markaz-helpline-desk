import { useState, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import Sidebar from '@/components/tickets/Sidebar';
import TicketList from '@/components/tickets/TicketList';
import ChatPanel from '@/components/tickets/ChatPanel';
import InfoPanel from '@/components/tickets/InfoPanel';
import { useKeyboardShortcuts } from '@/components/tickets/KeyboardShortcuts';
import { TicketsProvider } from '@/contexts/TicketsContext';

export type ViewType =
  | 'my-open'
  | 'unassigned'
  | 'all-assigned'
  | 'my-resolved-today'
  | 'all-resolved-today'
  | 'all-tickets'
  | 'ai-handling';

const SESSION_VIEW_KEY = 'crm_current_view';
const SESSION_TICKET_KEY = 'crm_selected_ticket';

const Tickets = () => {
  const { profile } = useAuth();
  const [currentView, setCurrentView] = useState<ViewType>(() => {
    try { return (sessionStorage.getItem(SESSION_VIEW_KEY) as ViewType) || 'my-open'; } catch { return 'my-open'; }
  });
  const currentViewRef = useRef<ViewType>(currentView);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(() => {
    try { return sessionStorage.getItem(SESSION_TICKET_KEY); } catch { return null; }
  });
  const [showInfo, setShowInfo] = useState(true);
  const [ticketsList, setTicketsList] = useState<any[]>([]);

  const handleViewChange = (view: ViewType) => {
    currentViewRef.current = view;
    setCurrentView(view);
    try { sessionStorage.setItem(SESSION_VIEW_KEY, view); } catch {}
  };

  const handleSelectTicket = (id: string | null) => {
    setSelectedTicketId(id);
    try {
      if (id) sessionStorage.setItem(SESSION_TICKET_KEY, id);
      else sessionStorage.removeItem(SESSION_TICKET_KEY);
    } catch {}
  };

  const handleNextTicket = () => {
    if (!selectedTicketId || ticketsList.length === 0) return;

    const currentIndex = ticketsList.findIndex(t => t.id === selectedTicketId);
    const nextIndex = (currentIndex + 1) % ticketsList.length;
    handleSelectTicket(ticketsList[nextIndex].id);
  };

  useKeyboardShortcuts({
    onCloseTicket: () => handleSelectTicket(null),
    onNextTicket: handleNextTicket
  });

  return (
    <TicketsProvider>
      <div className="flex h-screen bg-background overflow-hidden">
        {/* Left Sidebar */}
        <Sidebar currentView={currentView} onViewChange={handleViewChange} />

        {/* Middle Panel - Ticket List */}
        <TicketList
          currentView={currentView}
          selectedTicketId={selectedTicketId}
          onSelectTicket={handleSelectTicket}
          onTicketOpen={(ticket) => {
            const view = currentViewRef.current;

            // Stay in these views — never auto-switch away
            if (
              view === 'ai-handling' ||
              view === 'all-tickets' ||
              (ticket.status === 'Resolved' && (view === 'my-resolved-today' || view === 'all-resolved-today'))
            ) {
              return;
            }

            // Auto-switch for other cases
            if (ticket.status !== 'Resolved' && (ticket as any).ai_handled) {
              handleViewChange('ai-handling');
            } else if (ticket.status !== 'Resolved' && !ticket.assigned_agent_id) {
              handleViewChange('unassigned');
            } else if (ticket.assigned_agent_id === profile?.id && ticket.status !== 'Resolved') {
              handleViewChange('my-open');
            } else if (ticket.status !== 'Resolved') {
              handleViewChange('all-assigned');
            }
          }}
          onTicketsLoad={(tickets) => setTicketsList(tickets)}
        />

        {/* Right Panel - Chat */}
        <ChatPanel
          ticketId={selectedTicketId}
          onToggleInfo={() => setShowInfo(!showInfo)}
          showInfo={showInfo}
          onSelectTicket={handleSelectTicket}
        />

        {/* Far Right - Info Panel */}
        {showInfo && (
          <InfoPanel
            ticketId={selectedTicketId}
            onNextTicket={handleNextTicket}
            onClose={() => handleSelectTicket(null)}
          />
        )}
      </div>
    </TicketsProvider>
  );
};

export default Tickets;