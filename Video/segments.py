"""The voiceover, one text per segment (make_video.py reads it). Segment 1 plays over bunon_opener.mp4."""
SEGMENTS = {
    1: "Bangladesh's exporters hand big parts of their orders to smaller subcontracting factories. Today that runs on phone calls, WhatsApp and handwritten notebooks. Problems are found too late, and a late order can be cancelled by the buyer.",
    2: "Bunon is an AI coordinator for garment subcontracting. It reads the orders, plans the work, follows up with factories, and warns early, while a person approves every action.",
    3: "Bunon reads each delivery order, and every value it extracts must match a quote from the document. On real, anonymised orders it caught a real booking error: one style booked at a tenth of the normal fabric.",
    4: "It plans whole styles per factory, using an optimiser and thousands of simulated outcomes. Today's practice ships on time about ninety percent of the time; Bunon's plan raises that to ninety-two point one percent.",
    5: "Factories reply in Bangla or Banglish, and Bunon reads those messages. On day twelve, factory F1558 is at only sixty-four percent of its daily target. The exporter's own floor representative counted sixteen hundred pieces, while the factory reported eighteen hundred. Bunon flags the gap.",
    6: "Bunon shows the last day to act and prices every rescue. Moving two styles to factory F2829 has the lowest expected total cost without asking the buyer for more time: about two hundred and twenty-eight thousand taka, against five hundred and eighty thousand for overtime. The AI drafts the message; the person approves it.",
    7: "After quality check, both sides are rated. Factories build a verified delivery record, and exporters build a payment record, so good new factories can earn work on evidence, not contacts.",
    # 7b: "New factories can start with vouches and small trial orders" is left out: the factory account has no such screen
    "7b": "Factories use Bunon too. A factory owner sees new requests, replies in their own language, posts daily progress, and builds a verified record that wins the next order.",
    8: "The AI handles language and documents; every number comes from code. Bunon even works as an MCP server, so an exporter's own AI assistant can ask it directly. Bunon: trust, woven in.",
}

# What the voice is given instead, so that it says the names right (the texts above stay as written).
SAY = {"Bunon": "Boo-nun", "F1558": "F fifteen fifty-eight", "F2829": "F twenty-eight twenty-nine"}


def spoken(text: str) -> str:
    for word, said in SAY.items():
        text = text.replace(word, said)
    return text
