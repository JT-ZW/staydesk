<script>
  import {initials} from '#lib/directory.js';
  export let doc;
  export let compact = false;
  export let printable = false;
  const formatDate = value => new Date(value+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
  $: currency = doc.booking.currency;
  $: formatMoney = new Intl.NumberFormat('en-US',{style:'currency',currency,currencyDisplay:'code'});
  $: nights = Math.round((Date.parse(doc.booking.end)-Date.parse(doc.booking.start))/86400000);
  $: balance = (Math.round(doc.booking.total*100)-(doc.booking.payments ?? []).reduce((sum,p) => sum+Math.round(p.amount*100),0))/100;
</script>

<article id={printable ? 'print-document' : undefined} class="guest-document" class:compact class:modern={doc.settings.template === 'Modern'} style:--accent={doc.settings.color}>
  <header class="document-header">
    <div class="issuer">
      {#if /^https?:\/\/[^\s]+$/i.test(doc.settings.logo ?? '')}
        <img src={doc.settings.logo} alt="">
      {:else}
        <span class="issuer-mark" aria-hidden="true">{initials(doc.settings.name)}</span>
      {/if}
      <div><strong>{doc.settings.name}</strong>
        {#if doc.settings.address}<p>{doc.settings.address}</p>{/if}
        {#if doc.settings.email}<p>{doc.settings.email}</p>{/if}
        {#if doc.settings.phone}<p>{doc.settings.phone}</p>{/if}
      </div>
    </div>
    <div class="document-title"><h3>{doc.type === 'Receipt' ? 'Payment receipt' : 'Quotation'}</h3><span>{doc.number}</span></div>
  </header>

  <dl class="document-meta">
    <div><dt>Prepared for</dt><dd>{doc.guest.name}</dd>{#if doc.guest.email}<dd class="secondary">{doc.guest.email}</dd>{/if}</div>
    <div><dt>Issued</dt><dd>{formatDate(doc.issued)}</dd></div>
    {#if doc.expires}<div><dt>Valid through</dt><dd>{formatDate(doc.expires)}</dd></div>{/if}
  </dl>

  <section class="stay">
    <div class="stay-heading"><div><small>Accommodation</small><h4>{doc.property}</h4><p>{doc.booking.room || 'Whole unit'}</p></div>
      {#if nights > 0}<span>{nights} {nights === 1 ? 'night' : 'nights'}</span>{/if}
    </div>
    <dl class="stay-dates">
      <div><dt>Check-in</dt><dd>{formatDate(doc.booking.start)}</dd>{#if doc.settings.checkIn}<dd class="secondary">From {doc.settings.checkIn}</dd>{/if}</div>
      <div><dt>Check-out</dt><dd>{formatDate(doc.booking.end)}</dd>{#if doc.settings.checkOut}<dd class="secondary">By {doc.settings.checkOut}</dd>{/if}</div>
    </dl>
  </section>

  <section class="document-totals">
    {#if doc.payment}
      <div class="total"><div><span>Amount received</span><small>{doc.payment.type} · {formatDate(doc.payment.date)}</small></div><strong>{formatMoney.format(doc.payment.amount)}</strong></div>
      <dl class="payment-summary"><div><dt>Booking total</dt><dd>{formatMoney.format(doc.booking.total)}</dd></div><div><dt>Balance at issue</dt><dd>{formatMoney.format(balance)}</dd></div></dl>
    {:else}
      <div class="total"><span>Quoted total</span><strong>{formatMoney.format(doc.booking.total)}</strong></div>
    {/if}
  </section>
  {#if doc.settings.terms?.trim()}<footer><h4>{doc.payment ? 'Notes' : 'Terms and notes'}</h4><p>{doc.settings.terms}</p></footer>{/if}
</article>

<style>
  .guest-document{--tint:color-mix(in srgb,var(--accent) 8%,white);color:#1c2034;background:#fff;border:1px solid #e3e4ee;border-top:5px solid var(--accent);border-radius:12px;padding:clamp(16px,4vw,32px);line-height:1.45;overflow-wrap:anywhere;font-size:.9rem}
  .guest-document.modern{border-top:1px solid #e3e4ee;border-left:5px solid var(--accent)}
  .document-header,.issuer,.stay-heading,.total,.payment-summary>div{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}
  .document-header{border-bottom:1px solid #e3e4ee;padding-bottom:16px}
  .issuer{justify-content:flex-start;align-items:center}
  .issuer strong{font-size:1.03rem}
  .issuer img{max-width:95px;max-height:48px;object-fit:contain}
  .issuer-mark{display:grid;place-items:center;flex:0 0 37px;height:37px;background:var(--tint);color:#27243c;border-radius:9px;font-size:.8rem;font-weight:750}
  .issuer p,.document-title span,.secondary,.stay p{font-size:.8rem;color:#535c71}
  .document-title{text-align:right}
  .document-title h3{margin:0 0 3px;font-size:clamp(1.12rem,3vw,1.55rem);letter-spacing:-.04em}
  dl,dd{margin:0}
  dt,.stay-heading small{color:#535c71;font-size:.8rem}
  dd{font-weight:650}
  dd.secondary{font-weight:400}
  .document-meta{display:flex;gap:12px 26px;flex-wrap:wrap;margin:15px 0}
  .stay{border:1px solid #e3e4ee;border-radius:9px;padding:13px}
  .stay h4,footer h4{margin:2px 0}
  .stay-heading>span{font-size:.8rem;background:#f0eef8;border-radius:6px;padding:3px 7px;white-space:nowrap}
  .stay-dates{display:grid;grid-template-columns:1fr 1fr;gap:12px;border-top:1px solid #e3e4ee;margin-top:10px;padding-top:8px}
  .document-totals{margin-top:13px}
  .total{align-items:center;background:var(--tint);border-radius:8px;padding:11px 13px;font-weight:650}
  .total strong{font-size:clamp(1.05rem,3vw,1.4rem);text-align:right;font-variant-numeric:tabular-nums}
  .total small{font-weight:400;margin-top:2px}
  .payment-summary{padding:6px 12px}
  .payment-summary>div{padding:5px 0}
  footer{border-top:1px solid #e3e4ee;margin-top:12px;padding-top:8px;font-size:.8rem}
  footer p{white-space:pre-wrap}
  .compact{padding:12px;font-size:.8rem}
  .compact .document-header{flex-wrap:wrap;gap:6px;padding-bottom:8px}
  .compact .document-title{text-align:left}
  .compact .document-title h3,.compact .total strong{font-size:1rem}
  .compact .issuer img{max-width:60px;max-height:35px}
  @media screen and (max-width:490px){.document-header{flex-wrap:wrap}.document-title{text-align:left}.issuer img{max-width:70px}}
  @media print{
    .guest-document{padding:0 0 0 4mm;border-width:0 0 0 1.3mm;border-color:var(--accent);border-radius:0;box-shadow:none;print-color-adjust:exact}
    .document-header,.document-meta,.stay,.document-totals{break-inside:avoid}
  }
</style>
