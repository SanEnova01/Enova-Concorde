import React from 'react';
import { Link } from 'react-router-dom';
import { monthsNames } from './ticketConstants';

// Día de creación en hora de Lima (created_at llega en UTC: después de las 7 p. m. ya es "mañana")
const limaDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' });

// VISTA 3: CALENDARIO
const TicketsCalendarView = ({ tickets, calendarDate, setCalendarDate, onSelectDay }) => {
  const currentYear = calendarDate.getFullYear();
  const currentMonth = calendarDate.getMonth();

  const ticketsByDay = {};
  tickets.forEach(t => {
    const date = new Date(t.created_at || NaN);
    if (Number.isNaN(date.getTime())) return;
    const key = limaDay.format(date);
    (ticketsByDay[key] = ticketsByDay[key] || []).push(t);
  });

  const renderCalendarCells = () => {
    const daysCount = new Date(currentYear, currentMonth + 1, 0).getDate();
    const startOffset = new Date(currentYear, currentMonth, 1).getDay();
    const cells = [];

    for (let i = 0; i < startOffset; i++) cells.push(<div key={`empty-${i}`} style={{ backgroundColor: 'transparent' }}></div>);

    for (let day = 1; day <= daysCount; day++) {
      const dayString = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const matching = ticketsByDay[dayString] || [];

      cells.push(
        <div key={day} className="crm-calendar-cell" onClick={() => onSelectDay({ dateLabel: `${day} de ${monthsNames[currentMonth]}`, list: matching })}>
          <span style={{ fontSize: '12px', fontWeight: 'bold' }}>{day}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', overflowY: 'auto', maxHeight: '60px' }}>
            {matching.map(t => (
              <Link
                key={t.id}
                to={`/admin/tickets/${t.id}`}
                title={t.name}
                onClick={(e) => e.stopPropagation()}
                style={{ display: 'block', flexShrink: 0, textDecoration: 'none', backgroundColor: '#111111', color: '#ffffff', fontSize: '10px', padding: '2px 4px', borderRadius: '2px', cursor: 'pointer', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
              >
                {t.serial_number || t.id}
              </Link>
            ))}
          </div>
        </div>
      );
    }
    return cells;
  };

  return (
    <div className="crm-card-paper" style={{ marginTop: '16px' }}>
      <div className="crm-calendar-nav">
        <button onClick={() => setCalendarDate(new Date(currentYear, currentMonth - 1, 1))} className="crm-btn-border">Anterior</button>
        <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 'normal' }}>{monthsNames[currentMonth]} {currentYear}</h2>
        <button onClick={() => setCalendarDate(new Date(currentYear, currentMonth + 1, 1))} className="crm-btn-border">Siguiente</button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '8px', textAlign: 'center', fontWeight: 'bold', marginBottom: '10px', fontSize: '12px', color: '#666' }}>
        <div>Dom</div><div>Lun</div><div>Mar</div><div>Mié</div><div>Jue</div><div>Vie</div><div>Sáb</div>
      </div>
      <div className="crm-calendar-grid">{renderCalendarCells()}</div>
    </div>
  );
};

export default TicketsCalendarView;
