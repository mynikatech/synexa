import type {VideoSpeaker} from "./video";
/** Keep the host at the centre, alternating guests left and right. */
export function seatOrder(speakers:VideoSpeaker[]):VideoSpeaker[]{
 const host=speakers.find(s=>s.id==="moderator");
 if(!host)return [...speakers];
 const guests=speakers.filter(s=>s.id!=="moderator");
 return [...guests.filter((_,i)=>i%2===0).reverse(),host,...guests.filter((_,i)=>i%2===1)];
}
