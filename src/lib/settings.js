import {dateKey, offset} from './model.js';

export const settingsDefaults = {
  email:'',phone:'',address:'',checkIn:'15:00',checkOut:'11:00',stayNights:1,
  followupDays:0,defaultStatus:'Enquiry',sources:['Direct','Airbnb','WhatsApp','Phone','Other'],
  defaultSource:'Direct',quotePrefix:'',receiptPrefix:'',validDays:0
};

export const workspaceSettings = settings => ({...settingsDefaults,...settings});

export function bookingDefaults(settings, item = {}) {
  const start = item.start ?? dateKey();
  const from = new Date(start+'T12:00:00');
  return {
    start,end:offset(settings.stayNights,from),status:settings.defaultStatus,
    currency:settings.currencies.split(',')[0],source:settings.defaultSource,
    followup: settings.followupDays && ['Enquiry','Tentative'].includes(item.status ?? settings.defaultStatus)
      ? offset(settings.followupDays) : ''
  };
}

export function documentNumber(settings, type, count) {
  const prefix = type === 'Receipt' ? settings.receiptPrefix : settings.quotePrefix;
  return (prefix ? prefix+'-' : '')+String(count+1).padStart(4,'0');
}
