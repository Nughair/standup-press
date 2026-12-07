# Generates the sample paper migration: The Hollyhock Ledger, a fictional five-person team
# building a booking app for community gardens. One year of editions for the morgue + almanac.
import json
A, T, P, J, M = "Ada Okafor", "Tomás Reyes", "Priya Raman", "Jun Watanabe", "Mira Lindqvist"
E = [
 ("2026-01-12", "Plot map goes live for three pilot gardens", "Volunteers in Leeds can now see which beds are free without phoning anyone.",
  [(A,"shipped","Plot map is live for the three pilot gardens. Free beds show in green, taken ones in grey."),(P,"doing","Redrawing the bed icons, the current ones look like coffins."),(M,"kudos","Thanks Ada for staying late to get the map out before the Saturday open day."),(J,"blocked","Need someone with access to the old DNS account to move the domain.")]),
 ("2026-01-26", "Booking form loses four fields, gains a calendar", "Tomás cut the form to name, plot and week.",
  [(T,"shipped","Booking form is down to three fields plus a calendar. Old form had seven."),(J,"shipped","Domain moved, certs renewed, nobody noticed. Ideal."),(P,"note","Interviewed two garden coordinators. Both keep bookings in a paper diary and like it.")]),
 ("2026-02-09", "Paper diary wins argument, becomes printable rota", "Coordinators asked for paper. The team gave them paper.",
  [(P,"shipped","Printable weekly rota so coordinators can pin it to the shed door."),(A,"doing","Adding waitlists so popular plots stop getting double-booked."),(M,"kudos","Priya listened to the diary people instead of arguing with them. Good call.")]),
 ("2026-02-23", "Waitlists end the great double-booking of February", "Seven clashes last month, none since Thursday.",
  [(A,"shipped","Waitlists are live. First person in the queue gets an email when a plot frees up."),(J,"blocked","Email provider wants a business address before raising our sending limit. Who has one?"),(T,"doing","Fixing the calendar on small Android phones, the week view overflows.")]),
 ("2026-03-09", "Calendar finally fits on the coordinators' phones", "The week view now folds into days below 380 pixels.",
  [(T,"shipped","Calendar fits on small phones now. Tested on a borrowed 2019 Android."),(M,"shipped","Signed two more gardens: Hackney and Bristol Road."),(J,"kudos","Mira sorted the business address for the email provider in one afternoon.")]),
 ("2026-03-23", "Hackney and Bristol Road join the network", "Five gardens, 212 plots, one very busy spreadsheet import.",
  [(A,"shipped","Spreadsheet importer handled Hackney's 140 plots in one go."),(P,"doing","Designing a welcome email that doesn't read like a bank."),(J,"note","Backups now run nightly and we've actually restored one to check.")]),
 ("2026-04-13", "Spring rush tests the servers and the volunteers", "Bookings tripled in the first warm week.",
  [(J,"shipped","Added caching to the plot map; page load went from 2.1s to 0.6s during the rush."),(T,"blocked","Need copy for the 'plot taken' error. Currently says 'Error 409'."),(M,"kudos","Jun kept the site up through the busiest Saturday we've had.")]),
 ("2026-04-27", "'Error 409' retired in favour of plain English", "The message now says who has the plot until when.",
  [(T,"shipped","Plot-taken message is human now and shows when it frees up."),(P,"shipped","Welcome email shipped. Two coordinators replied to say thanks, to an automated email."),(A,"doing","Starting on seed swaps, people keep asking.")]),
 ("2026-05-11", "Seed swap board opens, tomatoes oversubscribed", "First 48 hours: 61 listings, 40 of them tomatoes.",
  [(A,"shipped","Seed swap board is live. Listings expire after two weeks."),(M,"note","We are going to need a tomato filter."),(J,"blocked","Image uploads are eating storage. Need a decision on max photo size.")]),
 ("2026-05-25", "Photos shrink, tomato filter ships", "Uploads are resized to 1200 pixels on the way in.",
  [(J,"shipped","Photos resized on upload, storage use down by about 80%."),(T,"shipped","Filter by plant on the seed board. Yes, there is a tomato button."),(P,"kudos","Tomás built the filter the same day Mira joked about it.")]),
 ("2026-06-08", "Hollyhock goes to the allotment conference", "Mira demoed live on garden Wi-Fi, which held.",
  [(M,"shipped","Demoed at the Allotments Association day. 14 gardens left their email."),(P,"doing","Turning conference feedback into a list. The top ask is watering rotas."),(A,"note","Database is fine at current size; no action needed till ~50 gardens.")]),
 ("2026-06-22", "Watering rotas arrive before the heatwave", "Plot holders can swap watering days with each other.",
  [(A,"shipped","Watering rota with swaps is live."),(T,"shipped","Rota reminders as a morning text, opt-in."),(J,"blocked","SMS costs doubled this week. Need a cap or a budget.")]),
 ("2026-07-13", "Texts capped, nobody's courgettes harmed", "Reminders now go only on your watering day.",
  [(J,"shipped","SMS capped at one per person per day; cost back to normal."),(P,"shipped","New plot cards with the holder's name painted-sign style."),(M,"kudos","Priya's plot cards are on three shed doors already.")]),
 ("2026-07-27", "Summer lull used for long-overdue tidy", "Tests added, two dead features removed.",
  [(A,"shipped","Removed the unused forum. 1,900 lines gone."),(T,"doing","Writing tests for booking edge cases, starting with leap years."),(J,"note","Holiday cover: I'm off 3 to 10 August, Ada has the pager.")]),
 ("2026-08-10", "Booking bug found by test written for leap years", "Turned out to be a time zone problem instead.",
  [(T,"shipped","Fixed bookings shifting a day for gardens set to Irish time. Found by the leap year test, oddly."),(A,"kudos","Thanks Tomás, that bug had been haunting the Dublin pilot."),(M,"shipped","Dublin pilot signed.")]),
 ("2026-08-24", "Dublin pilot opens with 88 plots", "First garden outside England.",
  [(M,"shipped","Dublin is live with 88 plots."),(P,"doing","Irish-language labels for the Dublin garden, with help from their secretary."),(J,"blocked","Need someone to check the new privacy notice before Dublin goes wide.")]),
 ("2026-09-07", "Harvest log lets plots brag about marrows", "Weights optional, photos encouraged.",
  [(A,"shipped","Harvest log is live. Biggest entry so far is a 9kg marrow in Bristol."),(P,"shipped","Irish-language labels shipped for Dublin."),(M,"shipped","Privacy notice reviewed and published.")]),
 ("2026-09-21", "Coordinators get a dashboard, keep the diary anyway", "Who's behind on fees, which plots are idle.",
  [(T,"shipped","Coordinator dashboard: idle plots, unpaid fees, waitlist length."),(P,"note","Leeds coordinator still uses the paper diary. Dashboard printed and stapled into it."),(J,"kudos","Tomás wrote the dashboard queries so they don't hammer the database. Thank you.")]),
 ("2026-10-12", "Fees can be paid at the gate by card", "No more envelopes of cash in the shed.",
  [(A,"shipped","Card payments for plot fees, via a QR code on the gate."),(J,"doing","Moving the nightly jobs to a queue so payment receipts don't wait."),(M,"blocked","Need a decision on refund policy before Bristol starts taking cards.")]),
 ("2026-10-26", "Refund policy agreed in one meeting", "Pro-rata, minus nothing. Short meeting.",
  [(M,"shipped","Refund policy agreed and written up in plain English."),(J,"shipped","Receipts now arrive in seconds, the queue works."),(T,"kudos","Mira kept the refund meeting to 20 minutes. A record.")]),
 ("2026-11-09", "Twelve gardens and counting", "Seven joined after the conference.",
  [(M,"shipped","Twelfth garden signed: Sheffield, 300 plots."),(A,"doing","Importer needs to handle split plots, Sheffield halves theirs."),(P,"doing","Winter mode for the map, beds shown dormant till March.")]),
 ("2026-11-23", "Split plots supported; Sheffield imports cleanly", "Half-plots show as two beds sharing a fence.",
  [(A,"shipped","Split plots in the importer and map. Sheffield is in."),(P,"shipped","Winter mode on the map."),(J,"blocked","Need to rotate the payment keys before December, need Mira's approval.")]),
]
PENDING = [
 (J,"shipped","Rotated the payment keys with Mira's sign-off. No downtime."),
 (P,"shipped","Year-end poster for every garden: their own plots, harvest totals, and a thank-you to the coordinator."),
 (T,"doing","Making the coordinator dashboard printable on one A4 page, because Leeds."),
 (A,"blocked","Sheffield wants bookings by text message. Need someone to scope what that costs."),
 (M,"kudos","Thank you all. Twelve gardens, 1,400 plot holders, and not one double-booking since February."),
 (M,"note","Last edition before the break goes out on the 18th. File your bits."),
]
def esc(s): return s.replace("'", "''")
out = ["-- Sample paper: The Hollyhock Ledger (fictional team, demo data)",
       "INSERT INTO papers (slug, name, motto, created_at) VALUES ('hollyhock-ledger','The Hollyhock Ledger','Grown locally, shipped weekly','2026-01-05') ON CONFLICT DO NOTHING;"]
KL = {"shipped":"Shipped","doing":"In Progress","note":"Notes"}
for i,(d,head,deck,ds) in enumerate(E,1):
    lead = next((x for x in ds if x[1]=="shipped"), ds[0])
    stories = [{"kicker":KL[k],"headline":b.split(".")[0][:80],"byline":f"By {a}","body":[b]} for a,k,b in ds if k in KL and (a,k,b)!=lead]
    stats = {k:sum(1 for x in ds if x[1]==k) for k in ["shipped","doing","blocked","kudos","note"]}
    stats["reporters"] = sorted({x[0] for x in ds})
    c = {"headline":head,"deck":deck,"lead":{"byline":f"By {lead[0]}","body":[lead[2]]},"stories":stories,
         "help_wanted":[{"title":"Wanted","text":b,"contact":f"Apply to {a}"} for a,k,b in ds if k=="blocked"],
         "letters":[{"text":b,"signed":a} for a,k,b in ds if k=="kudos"],
         "weather":{"summary":"Bright spells over the backlog","high":f"{stats['shipped']} shipped","low":f"{stats['blocked']} blocked"},
         "quote":{"text":lead[2],"who":lead[0]},"correction":"","stats":stats}
    ts = f"{d} 07:00:00+00"
    out.append(f"INSERT INTO editions (paper_slug, number, content, set_by, model, created_at) VALUES ('hollyhock-ledger',{i},'{esc(json.dumps(c, ensure_ascii=False))}'::jsonb,'archive',NULL,'{ts}') ON CONFLICT DO NOTHING;")
    for j,(a,k,b) in enumerate(ds):
        out.append(f"INSERT INTO dispatches (paper_slug, author, kind, body, edition_id, created_at) SELECT 'hollyhock-ledger','{esc(a)}','{k}','{esc(b)}',id,'{d} 0{j}:30:00+00'::timestamptz - interval '1 day' FROM editions WHERE paper_slug='hollyhock-ledger' AND number={i};")
for j,(a,k,b) in enumerate(PENDING):
    out.append(f"INSERT INTO dispatches (paper_slug, author, kind, body, created_at) VALUES ('hollyhock-ledger','{esc(a)}','{k}','{esc(b)}','2026-12-07 0{j}:15:00+00');")
open("netlify/database/migrations/20261207130500_sample_paper.sql","w").write("\n".join(out)+"\n")
print(len(out))
