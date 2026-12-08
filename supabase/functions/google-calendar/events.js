export function calendarEvent(booking, workspace, connection, appUrl) {
  const property = workspace.properties.find(item => item.id === booking.property);
  const time = (value,fallback) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value ?? '') ? value : fallback;
  return {
    summary: (property?.name ?? 'Staydesk booking')+' · '+(booking.room || 'Whole unit'),
    description: 'Confirmed Staydesk booking',
    source: {title:'Open Staydesk',url:appUrl},
    start: {dateTime:booking.start+'T'+time(workspace.settings.checkIn,'15:00')+':00',timeZone:connection.timezone},
    end: {dateTime:booking.end+'T'+time(workspace.settings.checkOut,'11:00')+':00',timeZone:connection.timezone},
    visibility: 'private',
    transparency: 'transparent',
    reminders: {useDefault:false,overrides:[{method:'popup',minutes:1440}]}
  };
}

export function desiredBookings(bookings, mappedIds, today) {
  return bookings.filter(booking => booking.status === 'Confirmed' &&
    (booking.end > today || mappedIds.has(booking.id)));
}
