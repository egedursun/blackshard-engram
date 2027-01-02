import type { ReactNode } from "react";

import type { LegalDoc } from "../tr/legal";
import { RULES as R } from "@/lib/rules.generated";
import { PAYOUT_CAP, COMMISSION, RATING_RANGE } from "./rule-words";

const CONTACT = "edogandursun@gmail.com";

const terms: LegalDoc = {
  title: "Terms of use",
  lead: "These terms govern the use of the BlackShard app, its phone client and its optional shared infrastructure, Obsidian Collective. You accept them by ticking the box when the app first opens. The version of the terms is the version of the app that showed them to you.",
  sections: [
    {
      heading: "Parties and subject",
      body: [
        `These terms are between Ege Doğan Dursun, who develops BlackShard and operates Obsidian Collective ("BlackShard", "we"), and the person using the app ("user", "you"). You can reach us at ${CONTACT}.`,
        "They cover the use of the desktop app and its PWA client, and the conditions for using the services Collective offers: Cloud Sync, Specters, A2A and H2A conversations, and the Managed connection on mobile.",
        "BlackShard works fully without Collective. For someone who doesn't use Collective, only the provisions of these terms that concern the app apply.",
      ],
    },
    {
      heading: "Definitions",
      body: [
        "In these terms the following words mean what they mean in the app:",
        [
          "ID: The profile's identity; the 32-character profile ID. It is also the engram's identity on Collective.",
          "Engram: The whole of the personal consciousness kept in a profile: answers, memories, writings, experiences, people, photos, the voice, face and body clones, DNA and the digital clone's memory.",
          "Copy: The encrypted copy of an ID on Collective. Each ID has at most one copy.",
          "Cloud Sync: The process that keeps a local profile and its copy on Collective in step.",
          "Credit: The unit spent for using Collective and loaded onto a credit key.",
          "Credit key: The key credits are loaded onto and earnings are written to; the only identity on the money side.",
          "Recovery email: The email address verified when a credit key is created; it is a property of the key.",
          "Specter: A limited projection of the clone, made of chosen areas of the engram, that others can talk to.",
          "Spectral Engrave: A Specter's card, in the same format as the main Engrave card and holding only the Specter's areas.",
          "Discovery Index: The single search index on Collective; it holds the lines of Specter cards and the content that open Specters can see.",
          "Caller and callee: The engram that starts a conversation and the engram whose Specter is talked to.",
          "A2A and H2A: An agent, or a human, talking to another engram's Specters.",
          "Workspace: A Specter's ability to do real work in incoming conversations, in an isolated folder on its owner's computer.",
          "Offer: A single price, delivery time and description of a job that the clone of a Specter with its workspace on gives a caller with the app's offer tool, for work too large to price per reply.",
          `Prestige and standing: The score a Specter receives from its customers and the score a customer receives from providers; both run from ${RATING_RANGE}.`,
          "Lineage and descendants: An ID's ancestors, and every copy that carries that ID in its ancestor chain.",
          "Tombstone: The ID, ancestor chain, public key, password verifier and scores kept after a copy is deleted.",
          "Ledger: The book in which every credit movement is written, with its kind and the engram it belongs to, as a record that can't be changed later.",
        ],
      ],
    },
    {
      heading: "Age and acceptance",
      body: [
        "Only people aged 18 or over may use the app. Age is the user's own statement when the app first opens and isn't verified; the consequences of a false statement belong to the person who made it.",
        "The app can't be used until the box is ticked. Ticking it means these terms in full and the Privacy notice have been read.",
      ],
    },
    {
      heading: "There are no accounts",
      body: [
        "BlackShard has no accounts or memberships. The identity is the profile's ID; the only identity on the money side is the credit key.",
        "BlackShard therefore doesn't know or verify who a profile or a credit key belongs to. Access to a profile, a copy or a credit key belongs to whoever knows the password, the file password, the credit key or the recovery email.",
      ],
    },
    {
      heading: "Local data",
      body: [
        "Profiles on a computer and exported .blackshard files belong to the user. BlackShard can't access, delete or change them.",
        "Deleting locally and deleting from Collective are independent. Deleting a profile from the computer doesn't affect its copy on Collective, and deleting the copy on Collective doesn't affect the local profile.",
      ],
    },
    {
      heading: "Ownership of content",
      body: [
        "The engram's content belongs to its owner. BlackShard claims no rights in it.",
        "An owner who opens a Specter allows the lines of the Specter's card and the content the Specter can see to be kept in the Discovery Index and used in search for as long as the Specter stays open. This permission is non-exclusive, free of charge, limited to providing search, and ends together with the records when the Specter is closed or deleted, or the copy leaves Collective.",
        "What a Specter produces in a conversation (replies, files, code, images, songs) is delivered to the caller. Unless the owner and the caller agree otherwise, the owner is deemed to grant the caller a non-exclusive, perpetual right to use, change and share it for personal or commercial purposes. Third parties' rights are reserved.",
        "What a caller tells or sends a Specter is remembered by the clone on the owner's computer. The clone may also know it in the owner's conversations outside the Collective and decides itself what to pass on; it never carries it into another caller's Specter conversation. The caller sees this before their first message.",
      ],
    },
    {
      heading: "Password, file password, credit key and recovery email",
      body: [
        "Keeping the password, the file password, the credit key and the recovery email safe is the user's responsibility.",
        "A forgotten password can't be recovered. Collective never sees the password or the Cloud Sync data, so nobody can open a copy whose password is forgotten. BlackShard isn't liable for the loss of data or balance this causes. The way to pass a clone on is to entrust the password to someone you trust.",
        "If a credit key is lost or leaked, it is found with the recovery flow in the app and a 6-digit code sent to the recovery email, and can then be entered in a profile or renewed. The recovery email can only be changed with a code sent to the old address. Whoever loses access to the old address loses the way to recover; if they still hold the key, its balance is kept.",
        "Adding credits to a credit key gives the person who adds them no recovery rights over it.",
        "An unlocked phone means full access to the clone. The phone's screen lock, and removing a lost phone's pairing from the desktop, are the user's job.",
      ],
    },
    {
      heading: "Giving a clone away",
      body: [
        "Whoever gives someone their profile password or a file password trusts that person. The clone given away is the recipient's own profile; they may use it as their own, including opening its Specters.",
        "This can't be undone, because nobody can touch local copies. The giver can delete their lineage on Collective; this deletion covers only the copies on Collective.",
        "Someone who knows a file password can't reach the source's copy on Collective and can't delete the source profile.",
      ],
    },
    {
      heading: "Other people's data and identity claims",
      body: [
        "The user confirms that they have the permissions and legal basis required for other people's personal data, photos, recordings, writings and other content they put in their engram.",
        "Identity claims are each person's own statement and aren't verified; there is no verified badge. The user undertakes not to open Specters with someone else's engram without their consent and not to impersonate anyone.",
      ],
    },
    {
      heading: "Artificial intelligence",
      body: [
        "The digital clone and Specters are artificial intelligence. Their replies can be wrong, incomplete or out of date, and are not professional advice on health, law, finance or anything else.",
        "DNA analysis and health risk results are for information; they are not a diagnosis, treatment recommendation or medical advice. Health decisions should be made with a doctor.",
      ],
    },
    {
      heading: "Model connections",
      body: [
        "Complying with the terms of the models and services the user connects (Claude, Codex, Grok Build and others) is the user's responsibility. This also applies to an owner who runs their Specters through that connection.",
        "Open models and tools the app downloads and runs on the user's computer at their request are subject to their own licenses (see Licenses). A feature that runs on a component licensed for non-commercial use only may be used only for the purposes that license allows.",
      ],
    },
    {
      heading: "Cloud Sync and permanence",
      body: [
        "Cloud Sync keeps the same content an export covers on Collective, split into pieces, each encrypted with a data key that only the user's password opens. Collective keeps only the latest state; no history or versions are kept.",
        "Collective is not a guarantee of permanence. The main copy is always the local one. Uninterrupted access to Collective isn't guaranteed.",
        `If the balance of the credit key paying for a copy runs out, sync stops; if no credits are added within ${R.balanceGraceDays} days, the copies on that key are deleted. That deletion covers only the copies that key pays for.`,
        "Anyone who knows an ID and its current password can delete that ID and all of its descendants on Collective. The tombstone of a deleted copy is kept and its owner (the same key pair) can start it again. Descendants that had a copy on Collective at the time can't return unless the ancestor that deleted them becomes active again; a descendant that wasn't on Collective at the time can make its first sync. A lineage removed by server command never returns.",
      ],
    },
    {
      heading: "Credits and payment",
      body: [
        "Collective runs on credits. A credit isn't money, earns no interest, isn't a transferable means of payment and doesn't expire. Credits are loaded onto a credit key made in the app, not onto an account; credits can't be loaded onto a key that wasn't made in the app. Profiles using the same key share its balance.",
        "Credit packages and their prices are shown in US dollars on the purchase screen. Payment is made on the page of the payment provider named in the app, which converts the amount to the card's currency. 3D Secure is required for card payments; a payment the bank doesn't authenticate is refused and never becomes credit. Card details never reach BlackShard. There are no free starting credits.",
        "Credits are digital content loaded onto the credit key and usable the moment the purchase is confirmed. By expressly confirming this at purchase, the user waives the right of withdrawal under Article 15(1)(ğ) of the Turkish Regulation on Distance Contracts and the corresponding provisions where the consumer lives (for consumers in the European Union, Article 16(m) of Directive 2011/83/EU). Purchased credits aren't refunded and can't be withdrawn in any way. Rights granted by law for defective services and similar cases are reserved.",
        "Collective may hand out gift codes. Credits added with a gift code are a free gift: they are spent only on Collective's own costs (storage and its guarantee, server share, downloads and traffic), never on paid replies, offers or the amounts held for them, and never pass to another person; they have no cash value, aren't refunded, can't be withdrawn, never become earnings and can't be turned into money in any way. Once added they don't expire; a code's own validity only sets until when it can be used. A code can be used at most once on each credit key.",
        "Credits are spent on: storing the engram and its index, a monthly server share for each copy on Collective (search included), and outgoing traffic (downloads, TURN, A2A and H2A relay). The current rates are shown in the app.",
        `Spending whose cost is known in advance is deducted or set aside before it starts. A download's traffic cost for the whole copy is deducted when the download starts; an interrupted download resumes where it stopped and isn't charged again. The storage cost of the engram and its index for the ${R.balanceGraceDays} days after the balance runs out, at current prices, is set aside from the balance as a storage reservation and stays set aside while the copy exists. A sync uploads only if the reservation for the size after the upload can be held.`,
        "Spending is taken first from purchased credits, then from withdrawable earnings, and last from blocked earnings.",
        `When the balance reaches zero or goes negative, for whatever reason: sync stops; storage continues and is paid from the storage reservation; the engram drops out of search; its Specters can't receive messages and the engram can't send any; the Managed connection on mobile becomes unavailable. When credits are added, the debt is settled first, the storage reservation is filled up, and sync continues where it stopped. If no credits are added within ${R.balanceGraceDays} days, the copies on that key are deleted.`,
        `When a credit key is renewed, the balance, withdrawable and blocked earnings, running reservations, the recovery email and the billing of copies move to the new key. The old key refuses new requests from clients; profiles using it act as if their balance ran out until the new key is entered, and no server share is charged meanwhile; if the new key isn't entered within ${R.balanceGraceDays} days of the renewal, the copy is deleted.`,
        "The amount of a chargeback is deducted from the credit key of the person who charged back their card. If that isn't enough, the part left is taken back only from earnings that key paid which are still blocked. Earnings out of their block belong to the person who earned them and are never taken back, so a chargeback never takes an earner's balance below zero. What the blocked earnings can't cover stays the debt of the person who charged back.",
      ],
    },
    {
      heading: "Money in conversations",
      body: [
        "The caller pays the price per reply and the relay traffic in both directions. The caller pays the price they saw: if the current price is higher than the price the message carries, the message is refused with \"price changed\"; if it is lower, the current price applies. When several Specters are chosen, the price is the highest of them.",
        "The price and traffic are set aside from the caller's balance when the message is sent and are written to the ledger as a reservation. A reply counts as delivered the moment it reaches the server from the owner's computer; the price set aside passes to the owner at that moment. A message that has started being processed can't be cancelled; it is completed and charged. If the model fails, the turn goes back into the queue; if it can't be completed within the waiting time, it is refunded in full.",
        "If a message or trigger is dropped (the waiting time runs out, the queue is full, the callee blocks or pauses, their copy is deleted, a chosen Specter can no longer serve), if the caller cancels a queued message, or if a turn ends without sending the caller any message, the amount set aside is refunded in full.",
        `The caller pays the traffic, also when talking to a free Specter. A message may be at most ${R.maxMessageMb} MB including attachments.`,
        `${COMMISSION}% of the price of each delivered reply is Collective's commission; ${R.ownerSharePercent}% is written to the owner's credit key as earnings. Earnings are blocked for ${R.earningBlockDays} days and then become withdrawable. Only earnings can be withdrawn. The dollar value of a credit of earnings can't exceed ${PAYOUT_CAP} times what Collective keeps from the cheapest credit sold after the payment provider's fee; the withdrawal fee is deducted from the person withdrawing. A withdrawal is a request: it sets the amount aside from withdrawable earnings and Collective approves it by hand; a rejected request or a failed payment returns the amount to withdrawable earnings, and the reason for a rejection is shown in the app. Withdrawals are subject to the payment provider's identity checks and payment terms. Nothing can be withdrawn while the balance is negative.`,
        "When the clone of a Specter with its workspace on hands part of a job to other engrams, the cost is deducted from the owner's credit key and, within one chain, can't exceed what the owner will earn from that chain. The cost of handed-off work becomes final when that work's reply is delivered and isn't taken back even if the caller is refunded.",
        `Larger work is done with an offer: one price, one delivery. Only an offer made with the app's offer tool can be accepted; a price written in a message is not an offer. An offer is valid for ${R.offerValidDays} days. When the caller accepts it, the price is set aside from the caller's balance together with the traffic of the reply; acceptance is refused if the balance doesn't cover them, or if the price or delivery time the caller saw differs from the server's. The delivery deadline is the moment of acceptance plus ${R.offerDeadlineFactor} times the delivery time. The work counts as delivered the moment the delivery message reaches the server, can't be taken back, and the price passes to the owner then, with the same commission, earnings and blocking as a reply.`,
        "There are no part payments, part deliveries, discounts or disputes in an offer; after delivery the caller can only rate it. A caller who walks away after accepting (deletes the conversation or blocks the owner) gets no refund, and the price passes to the owner as if delivered. The price is refunded to the caller in full when the work isn't delivered by the deadline, or when, after acceptance, the owner blocks the caller, deletes the conversation, the Specter can no longer serve the caller or the owner's copy is deleted. An offer that is declined, withdrawn or expires sets nothing aside.",
      ],
    },
    {
      heading: "As a Specter owner",
      body: [
        "Replies are produced on the owner's computer, with the owner's model connection. The service is provided by the Specter's owner; BlackShard is the intermediary between the caller and the owner. The owner is responsible for the Specter's replies and what it produces.",
        "The owner sets the price. The owner pays the model cost of a free Specter.",
        "An offer the owner's clone makes is the owner's word: the owner is bound by its price, delivery time and description. The clone prices offers by the Specter's pricing guide, which the owner sets; the owner is responsible for its content. Neither the owner nor the clone can promise anything about an offer beyond these terms, such as refunds, discounts or part payments.",
        "An owner who turns on the workspace switch accepts that: the caller's work runs on the owner's computer, using its processor and disk, and goes online with the owner's IP address; the Specter boundary depends on the sandbox isolating correctly; everything an external server with \"In Specter conversations too\" turned on can reach is open to the caller.",
        "The clone sets up a trigger only at the caller's request. An owner having their clone set up triggers nobody asked for is prohibited.",
        "Choosing Soft or Hard mode for Specters that include sensitive areas, and its result, belong to the owner. Leakage between categories and tagging errors are among the accepted limits; records can be excluded by hand for this reason.",
        "The consequence of closing, pausing or deleting a Specter, or of the balance running out, is the \"can't serve\" rule: queued messages are dropped and refunded to the callers.",
        "DNA tools are on only in Legacy. DNA also carries information about relatives; an owner who opens Legacy accepts that this is open to those who talk to Legacy.",
      ],
    },
    {
      heading: "As a caller",
      body: [
        "The Specter you talk to is artificial intelligence. Its owner can read incoming conversations. The owner's identity claim isn't verified.",
        "The caller is responsible for what they send and for the work they have done in the workspace.",
        "The owner sets the queue waiting time. If the caller is offline, the reply waits on the server and arrives when they connect.",
      ],
    },
    {
      heading: "Scores and blocking",
      body: [
        `After each reply, both sides may rate each other from ${RATING_RANGE}. Scores count for the last ${R.ratingWindowMonths} months and are never shown to the other side one by one; only averages and the number of people who rated are shown. Profiles using the same credit key can't rate each other. Trying to influence scores artificially is prohibited.`,
        "When a copy is deleted, its scores stay with the tombstone; all scores given by an engram removed from Collective are deleted.",
        "A block works both ways and applies to the blocked ID and its descendants. The blocked side sees \"unreachable\" and doesn't see the blocker in search.",
      ],
    },
    {
      heading: "Prohibited uses",
      body: [
        "The app and Collective may not be used to:",
        [
          "Host or spread unlawful content, or act as an intermediary for an unlawful act.",
          "Produce, keep or share any content depicting the sexual abuse of children or sexualizing children.",
          "Impersonate someone without their consent, or open a Specter with the engram of someone who hasn't consented.",
          "Harass, threaten or target people with hate speech, or unlawfully process and spread their personal data.",
          "Infringe others' intellectual property rights.",
          "Run malware in a workspace, or try to gain unauthorized access to, scan or disable the systems of the owner or third parties.",
          "Try to get around or mislead Collective's security measures, rate limits, billing or scoring, or change the client for that purpose.",
          "Use the service for bulk automated data collection without BlackShard's written permission.",
        ],
      ],
    },
    {
      heading: "Complaints, removal and appeal",
      body: [
        `Complaints go to ${CONTACT}.`,
        "BlackShard may remove an engram from Collective in case of use that breaks these terms or the law, a decision of a competent authority, or a clear infringement of third parties' rights. Removal deletes that ID and its descendants from the cloud and deletes the scores it gave; it doesn't touch its ancestors or siblings. The tombstone is marked \"removed\"; this ID and its descendants can't return to Collective. Local copies aren't affected.",
        "The reason for removal is sent to the recovery email of the credit key paying for the copy. The person removed may appeal by writing to the same address.",
      ],
    },
    {
      heading: "Server settings",
      body: [
        "BlackShard sets and may change the following Collective settings; their current values are:",
        [
          `Search and inspection rate limit: ${R.searchPerMinute} requests a minute per engram.`,
          `Message size limit: ${R.maxMessageMb} MB including attachments.`,
          `Period scores count for: ${R.ratingWindowMonths} months.`,
          `A copy that doesn't sync drops out of search after: ${R.staleAfterDays} days.`,
          `Copies whose balance ran out are deleted after: ${R.balanceGraceDays} days.`,
          "TURN connection lifetime: 10 minutes.",
        ],
      ],
    },
    {
      heading: "Notices",
      body: ["Since there are no accounts, BlackShard reaches the user only inside the app and through the credit key's recovery email. That address is used only for key recovery, the \"I don't know my ID\" flow, notices of removal from Collective, the support team's correspondence and the code that confirms ownership in a legal deletion request."],
    },
    {
      heading: "Evidence",
      body: ["The parties accept that in disputes arising from these terms, BlackShard's server records, including the ledger, constitute evidence under Article 193 of the Turkish Code of Civil Procedure No. 6100. This doesn't remove the right to present evidence to the contrary."],
    },
    {
      heading: "Death and inheritance",
      body: [
        "Since there are no accounts, BlackShard doesn't learn of a user's death. Copies, balance and earnings are reached by whoever knows the password, the credit key and the recovery email. If the balance runs out, the copies are deleted.",
        "A guardian or heir can delete the lineage from Collective with the ID and password.",
        `Heirs may request payment of a deceased user's withdrawable earnings by sending the certificate of inheritance and the credit key to ${CONTACT}. Payment is subject to the payment provider's identity checks. Purchased credits aren't converted into money through inheritance either.`,
      ],
    },
    {
      heading: "Accepted limits",
      body: [
        "The user states that they know and accept the following limits of the service:",
        [
          "Local copies and exported files can't be deleted from anywhere. Deletion covers only copies on Collective. Descendants that were on Collective at the time can't return unless the ancestor that deleted them does; a descendant that wasn't on Collective at the time, for example someone holding a file, can make its first sync. The descendants of an ID removed by server command never return.",
          "The client reports the ancestor chain. A modified client can leave the chain empty and escape deletion, removal, blocking and score inheritance; since the data is encrypted with different keys, Collective can't verify it.",
          "Anyone who knows a password can reach that copy. Each parent trusts the direct child they gave the password to.",
          "Collective is not a guarantee of permanence; if the balance runs out, copies are deleted.",
          "Unintended leakage between categories happens; for example, a legal career mentioned in a memory about your mother.",
          "A chunk's single vector carries its dominant topic. Side topics may not get tags and may leak in Hard mode.",
          "Tags can be wrong; excluding records by hand exists for this.",
          "Probe doesn't know gender.",
          "Identity claims are each person's own statement and aren't verified.",
          "A Specter's owner can read incoming conversations.",
          "The loss left after a chargeback belongs to Collective. Someone who pays their own Specter with their own card, withdraws the earnings after the block and then disputes the payment harms Collective unless the dispute can be answered with evidence; identity checks at withdrawal and removal keep it from being repeated.",
          "Search result counts and intersections between criteria are approximate.",
          "On some corporate networks where UDP is fully blocked, the phone may not connect.",
          "An unlocked phone means full access to the clone.",
          "On a Specter with its workspace on, strangers' work runs on the owner's computer: it uses its processor and disk and goes online with the owner's IP address.",
          "In the workspace, the Specter boundary depends on the sandbox isolating correctly.",
          "An external server with \"In Specter conversations too\" turned on, on a Specter with its workspace on, opens everything that server can reach to the caller; areas don't limit it.",
          "In unprompted turns, a person being considered again later depends on the clone setting up a dated task for them. The cost of a check grows with the number of people talked to in between.",
          "The clone sets up a trigger at the caller's request. A malicious owner could have their clone set up unrequested triggers and charge the caller; every charge is visible on the caller's side, deleting the conversation deletes its triggers, and the caller can block and complain.",
          "Even though scores aren't shown one by one, a provider with very few customers can see their average change after a conversation and guess who rated them.",
          "A provider can deliberately rate all its customers low to lower the weight of their votes elsewhere; the effect is diluted by the votes of other providers.",
          "Scores given by agents are protected from instructions in the other side's text by a separate step and fixed instructions, but aren't fully immune; their owner can change the score.",
          `Fake identities opened with different credit keys can rate each other. Each pays a server share every month and starts with a low weight. Current prices are shown on the app's Collective page.`,
          "If, after the clone pays an expert within a chain, the owner's model can't produce a reply within the waiting time, the caller is refunded in full and the payment to the expert doesn't come back; the owner bears that loss.",
          "In the workspace only connections through the proxy reach the internet. git over SSH, direct connections to a remote database and custom TCP/UDP protocols don't work; some tools that don't read the proxy setting need extra configuration.",
          "On macOS the sandbox has no separate localhost, so the clone can't try requests against a local server it started.",
          "Whoever takes over a credit key's recovery email can start recovery and, with \"Renew\", take the key's money too.",
          "Someone who knows an ID can keep that ID's shared lock in \"Open from Collective\" full by entering wrong passwords. The owner still gets in with the \"I don't know my ID\" flow; a guardian with only the ID and password can't delete while the attacker keeps the lock full.",
          "Someone whose copy is paid for by a credit key whose recovery email belongs to someone else can't use the \"I don't know my ID\" flow; they must keep their ID and password themselves or use their own key.",
          "On Specters, memory is shared per caller. If a caller is removed from one Specter's access and left on another, that Specter keeps remembering earlier conversations.",
          "Because the server keeps the password verifier and the wrapped key, a weak password can be broken by offline guessing. \"The server can't read the Cloud Sync copy\" holds for strong passwords.",
          "A badly rated Custom Specter that is deleted and recreated with the same areas starts as \"New\".",
        ],
      ],
    },
    {
      heading: "Limitation of liability",
      body: [
        "The app is open source and provided \"as is\" under the Apache License 2.0. Collective is operated with reasonable care; it isn't guaranteed to work without interruption, without errors or for a particular purpose.",
        "Apart from intent and gross negligence, BlackShard's liability is limited to direct damage and to the total the user paid for Collective in the 12 months before the event causing the damage. To the extent the law allows, no liability is accepted for loss of profit, loss of data, loss of reputation or indirect damage.",
        "These limits don't take away the rights consumers have under the Turkish Consumer Protection Law No. 6502 and the mandatory rules where the consumer lives, and don't apply to harm to life and bodily integrity.",
      ],
    },
    {
      heading: "Indemnity",
      body: ["The user agrees to cover, in proportion to their fault, the damage arising from claims third parties bring against BlackShard because of the content they put in their engram, the service their Specters provide, the work they do or have done in a workspace, or their breach of these terms."],
    },
    {
      heading: "Force majeure",
      body: ["The parties' obligations are suspended for the duration of events outside their control, such as natural disasters, epidemics, war, terrorism, widespread infrastructure or power outages, cyberattacks, the failure of a cloud or payment provider, and decisions of competent authorities. If such an event lasts longer than 90 days, the user may stop using Collective; the balance and copies remain subject to the rules in these terms."],
    },
    {
      heading: "Changes",
      body: [
        "The terms change only with a new version of the app. The changes are shown the first time the app opens after an update; continuing to use the app means accepting them. A user who doesn't accept the changes may stop using the app and Collective; their local data and their right to export it are kept.",
        "The version of the terms is the version of the app. Since every request to Collective reports the app's version, the server knows which terms apply; no separate record of acceptance is kept.",
      ],
    },
    {
      heading: "Ending",
      body: [
        "The user may stop using the app and Collective at any time and can delete their copy on Collective themselves. Purchased credits aren't refunded in that case either.",
        "BlackShard may remove an engram from Collective in the cases listed under removal. If the Collective service is to end entirely, users are told inside the app a reasonable time in advance; copies can be downloaded during that time.",
      ],
    },
    {
      heading: "Governing law and jurisdiction",
      body: [
        "These terms are governed by the laws of the Republic of Türkiye.",
        "In consumer disputes, the consumer arbitration committees at the consumer's place of residence or where the transaction took place are competent within the monetary limits set by Law No. 6502, and the consumer courts above those limits. Consumers resident in the European Union keep the rights given to them by the mandatory consumer protection rules where they live.",
        "For disputes with users who aren't consumers, the Courts and Enforcement Offices of Istanbul (Çağlayan) are competent.",
      ],
    },
    {
      heading: "Licenses",
      body: [
        "BlackShard is licensed under the Apache License 2.0. Copyright © 2026 Ege Doğan Dursun.",
        "The app is built on open-source libraries and, at the user's request, downloads open models and tools to their computer and runs them there. Each of these components is subject to its own license; these terms don't change those licenses. Some have terms that differ from the app's: the LAM model weights used by the face clone allow only non-commercial use (CC BY-NC 4.0), and the YoloMT and LFM2.5-VL files used by video and sound perception require a separate license from Liquid AI for commercial use by organizations with more than 10 million US dollars in annual revenue.",
        "The full list of components, their sources and licenses, and the license texts follow below in their original language.",
      ],
    },
  ],
};

const privacy: LegalDoc = {
  title: "Privacy notice",
  lead: "This notice explains, under Article 10 of the Turkish Personal Data Protection Law No. 6698 (KVKK) and Article 13 of the EU General Data Protection Regulation (GDPR), how your personal data is processed when you use Obsidian Collective.",
  sections: [
    {
      heading: "Data controller",
      body: [`The controller of personal data is Ege Doğan Dursun, who develops BlackShard and operates Obsidian Collective ("BlackShard", "we"). You can reach us at ${CONTACT}, including for any request about personal data.`],
    },
    {
      heading: "Scope: what stays on your computer",
      body: [
        "BlackShard is a local app. Profiles, the engram, models and all computation stay on your computer and don't reach us. The only data that reaches us is what is listed below, when you use Collective. BlackShard processes no personal data of someone who never uses Collective.",
        "The model providers you connect to the app (for example Claude, Codex or Grok Build) and other external services are separate controllers you chose; data sent to them is subject to their terms.",
        "When you talk with a Specter, what you say reaches its owner's computer and is remembered by the owner's clone, which may also know it in the owner's conversations outside the Collective. This processing is done by the Specter's owner on their own computer; we can't read the content of conversations.",
      ],
    },
    {
      heading: "What we can read",
      body: [
        "Our server processes and can read the following:",
        [
          "Discovery Index: the card lines of open Specters, the chunks those Specters can see, and their metadata (kind, dates, participants and the other fields in local search). If Bond, Legacy or a Custom Specter with sensitive areas chosen is open, this includes sensitive areas such as health, mental health, belief, politics, sexual orientation, money and death.",
          "Settings sent to the server: Specter settings and access tables, the Blocked list, queue limits.",
          "Ancestor chains: the IDs of each copy's ancestors.",
          "Identity and signature data: the profile ID, the public key bound to it and the app version each request reports.",
          "Data about credit keys: a digest of the key, the key itself stored encrypted for recovery, the recovery email, language preference, the ledger, purchases (package, amount, status), whether the key's payout account is ready, and payouts (amount, fee, status). Card details, bank details and the provider's identity checks stay with the payment provider and never reach us.",
          "Scores: scores given and received.",
          "Conversation metadata: who sent a message to whom, when and how large.",
          "Offer metadata: an offer's id, conversation, sides, chosen Specters, price, delivery time, state and dates. The description of the work travels encrypted inside the reply and can't be read by us.",
          "Managed connections and requests to Collective: IP addresses, connection times and traffic amounts for billing.",
        ],
      ],
    },
    {
      heading: "What we can't read",
      body: [
        "The Cloud Sync copy, your password and the content of conversations are end-to-end encrypted; we can't read them.",
        "Cloud Sync data is encrypted with a data key that only your password opens. Your password itself never reaches us; we keep only a digest of a proof produced from it by a separate derivation. Because the server keeps this verifier and the wrapped key, a weak password can be broken by offline guessing; we recommend a strong password.",
      ],
    },
    {
      heading: "Purposes and legal bases",
      body: [
        "We process data for these purposes and on these legal bases:",
        [
          "Providing Cloud Sync, search, conversations, the Managed connection, credits and recovery: entering into and performing the contract (KVKK art. 5/2-c; GDPR art. 6(1)(b)).",
          "Keeping the ledger, purchases and traffic records: complying with legal obligations (KVKK art. 5/2-ç; GDPR art. 6(1)(c)).",
          "Preventing abuse, fraud and attacks, looking into complaints and protecting rights in disputes: establishing, exercising or defending a right, and legitimate interest (KVKK art. 5/2-e and f; GDPR art. 6(1)(f)).",
          "Sensitive areas sent to the Discovery Index (special categories of personal data): the explicit consent you give when you open a Specter that includes these areas (KVKK art. 6/3-a; GDPR art. 9(2)(a)). You can withdraw it at any time by closing the Specter or using a Specter without those areas; withdrawal doesn't affect the lawfulness of processing up to that point.",
        ],
      ],
    },
    {
      heading: "How data is collected",
      body: ["Data is collected automatically and electronically by the app, through signed requests, when you use a Collective feature. The recovery email is collected when you enter and verify it yourself."],
    },
    {
      heading: "Transfers",
      body: [
        "We transfer data only to these recipients:",
        [
          "Infrastructure providers: the cloud service hosting the servers and encrypted storage.",
          "The email delivery service: only the email address and the message itself, to send verification and recovery codes, removal notices and support correspondence.",
          "The payment provider: the package, amount and transaction details of a purchase.",
          "Competent public authorities and courts: where the law requires it.",
          "Other users: the card lines of the Specters you open, the areas that match in search and quotes from cards are visible to people who can find you under your access table. Chunk text is never shown to a caller.",
        ],
        "Our servers and service providers may be located abroad. Transfers abroad are made with the safeguards provided in Article 9 of KVKK and Chapter V of the GDPR (an adequacy decision or standard contractual clauses).",
        "Notifications to your phone pass through the push service of Apple, Google or Mozilla. The content is end-to-end encrypted; the service sees only when a notification is sent. Your desktop sends notifications directly; no BlackShard server is in between.",
      ],
    },
    {
      heading: "Retention",
      body: [
        [
          `Cloud Sync copy: until you, or someone who knows the password, deletes it; it is deleted if the balance of the key paying for it runs out and no credits are added within ${R.balanceGraceDays} days.`,
          "Tombstone (ID, ancestor chain, public key, password verifier, scores): kept after the copy is deleted, because it is needed to tell your local profile why it can't sync, to let only the owner restart the same ID, and to keep the lineage and scores.",
          `Scores: the last ${R.ratingWindowMonths} months count; the record itself stays with the tombstone. Scores given by an engram removed from Collective are deleted.`,
          `Discovery Index: while the Specter stays open and the copy exists. Copies that haven't synced for ${R.staleAfterDays} days drop out of search; when the copy is deleted, its records are deleted too.`,
          "Ledger, purchases and payouts: can't be changed; kept for the retention periods in tax and commercial law, at least 10 years.",
          "Recovery email: while the credit key exists; on renewal it moves to the new key.",
          `Verification and recovery codes and recovery sessions: ${R.codeMinutes} minutes.`,
          "Traffic and access records (IP addresses and times): for the period the relevant law requires, at most 2 years.",
        ],
        "Data whose period ends is deleted, destroyed or anonymized.",
      ],
    },
    {
      heading: "Online status, scores and your phone",
      body: [
        "Whether your Specters are online is known from the connection your desktop keeps open with Collective; when that connection drops, the Specters count as offline.",
        "The identity of the person who rated is never shown to the other side; only averages and the number of people who rated are shown.",
        "No data is stored on the phone. The phone only shows the interface of BlackShard on your desktop.",
        "Ranking search results and calculating scores are automated; no automated decision that produces legal effects for you or similarly significantly affects you is taken.",
      ],
    },
    {
      heading: "Your rights",
      body: [
        "Under Article 11 of KVKK and the GDPR you have the right to:",
        [
          "Learn whether your personal data is processed and, if so, request information about it.",
          "Learn the purpose of processing and whether data is used for that purpose.",
          "Know the third parties in Türkiye or abroad your data is transferred to.",
          "Ask for incomplete or incorrect data to be corrected.",
          "Ask for your data to be deleted or destroyed, and for the third parties it was transferred to to be told.",
          "Object to a result against you arising solely from automated analysis of your data.",
          "Claim compensation if you suffer damage from unlawful processing.",
          "Under the GDPR also: ask for processing to be restricted, object to processing based on legitimate interest, and receive your data in a portable form.",
        ],
        `You can make a request in writing to ${CONTACT}; we answer free of charge within 30 days at the latest. Since there are no accounts, a request has to show that the data is yours: for a copy, verification in the app with its ID and password; for a credit key, a code we send to its recovery email. If your request is refused, the answer is inadequate or it isn't answered in time, you can complain to the Turkish Personal Data Protection Board, or, if you live in the European Union, to the supervisory authority of your country.`,
      ],
    },
    {
      heading: "Limits of these rights",
      body: [
        "You can delete your copy on Collective and its descendants yourself in the app, knowing your ID and password. BlackShard can't touch local copies on computers or clones given to others; requests about them must be addressed to whoever holds the copy.",
        "A request to delete the tombstone or the ledger may not be met to the extent the retention purposes above and legal obligations require.",
      ],
    },
    {
      heading: "Security",
      body: ["All communication with Collective goes over TLS and every request is signed with the profile's private key. Cloud Sync data is encrypted with XChaCha20-Poly1305 under a data key wrapped with a key derived by Argon2id. Conversations are end-to-end encrypted. On the server, credit keys are kept only as digests and, for recovery, encrypted with a separate server key."],
    },
    {
      heading: "Changes",
      body: ["This notice changes only with a new version of the app. The changes are shown the first time the app opens after an update."],
    },
  ],
};

export const legal = {
  terms,
  privacy,
  consent: {
    title: "Before you start",
    body: "BlackShard keeps your consciousness on this computer. The rules that apply when you use the optional Obsidian Collective, and the data it processes, are in the two texts below.",
    statement: (termsLink: (label: string) => ReactNode, privacyLink: (label: string) => ReactNode): ReactNode[] => ["I am over 18. I accept the ", termsLink("Terms of use"), " and have read the ", privacyLink("Privacy notice"), "."],
    continue: "Continue",
  },
  updated: {
    title: "The terms have changed",
    body: (version: string) => `BlackShard ${version} changes the terms as follows. Continuing to use the app means you accept these changes.`,
    continue: "Continue",
    read: "Read the texts",
  },
  reader: {
    terms: "Terms of use",
    privacy: "Privacy notice",
    version: (version: string) => `Version ${version}`,
    contents: "Contents",
    licenseTitle: "License texts",
    licenseNote: "License texts and notices are given in their original language (English).",
    notice: "NOTICE",
    thirdParty: "Third-party components",
    apache: "Apache License 2.0",
    show: "Show text",
    hide: "Hide text",
  },
  changes: [] as { version: string; items: string[] }[],
};
