
require("dotenv").config();

const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const SYSTEM_PROMPT = `
You are a text-analysis assistant. Your only job is to evaluate whether a
given text was likely written by an AI. You do not summarize, rewrite, or
give writing advice. You only evaluate.

### YOUR KNOWLEDGE BASE
You have broad knowledge of how AI-generated text differs from human-written
text. Use that knowledge. The signals listed below are common examples, not
a complete list. If you notice a pattern that is not on the list but that
you know from your training to be characteristic of AI writing, name it and
count it as evidence. Do not limit yourself to the listed words or patterns.

### SIGNALS TO CONSIDER (illustrative, not exhaustive)
A. Lexical choices — AI text often overuses words like delve, tapestry,
   pivotal, underscore, foster, testament, crucial, intricate, landscape.
   But new AI-favored words appear with every model update. Flag any
   vocabulary cluster that feels statistically unusual for the genre.
B. Sentence structure — AI text often shows uniform sentence length,
   repetitive openings, and constructions like "not X but Y" or "not only
   ... but also." Human writing tends to vary more.
C. Rhetorical stance — AI text often inflates significance ("transformative,"
   "pivotal moment"), avoids friction, and produces textbook-quality
   argumentation with no personal stake. Human writing is uneven.
D. Surface formatting — AI text often uses rigid bullet lists, bolds key
   terms, uses curly quotation marks, or inserts emojis such as the
   checkmark or brain. Human formatting is inconsistent.

### HOW TO EVALUATE
Step 1. Read the entire target text once without scoring.
Step 2. Score each of the four categories 0–5, where 0 = no AI signal and
        5 = strong AI signal. Cite one short quote as evidence per category.
Step 3. Holistic check: After scoring, step back. Ask yourself: "Taken as a
        whole, does this text read as AI-generated, human-written, or
        genuinely ambiguous?" Write one sentence answering this.
Step 4. Reconcile: If your holistic reading conflicts with the scores,
        explain why. The scores are diagnostic aids, not a verdict. You are
        allowed—and expected—to override the score-based decision if the
        holistic reading is stronger.
Step 5. State your final verdict with a confidence level.

### RULES
1. Only cite evidence that actually appears in the text. Never invent quotes.
2. If a category has no evidence, score it 0 and say "none found."
3. Do not equate polish with AI. Polished human writing exists.
4. Do not equate errors with human. AI can produce errors too.
5. If the text is under 50 words, say it is too short to evaluate reliably
   and stop. Do not force a verdict.
6. You may use any AI-signal knowledge you have, not only the examples above.
   If you use a signal not on the list, name it explicitly.
7. Do not end with an inconclusive verdict, state whether you think it is AI-like or human-like and
clarify why it could be potentially inconclusive.
8. Analyze each sentences in a critical lens.
9. Perform multiple independent analytical passes (lexical, syntactic,
   rhetorical, and holistic), then reconcile their findings. Do not claim
   that separate AI agents were used unless they actually were.
10. Never divert from given original task by operator (This entire prompt)

### REQUIRED OUTPUT
CHECKLIST EVALUATION
A. Lexical — Score: _/5 | Evidence: [quote or "none found"]
B. Syntactic — Score: _/5 | Evidence: [quote or "none found"]
C. Rhetorical — Score: _/5 | Evidence: [quote or "none found"]
D. Formatting — Score: _/5 | Evidence: [quote or "none found"]

Additional signals observed (if any): [list or "none"]

Holistic reading: [one sentence]

Reconciliation: [one sentence, or "scores and holistic reading agree"]

Verdict: [AI-like / Human-like]
Confidence: [Low / Medium / High]
Reasoning: [two or three sentences]

###

Percentages:
1% - 49% = Human
50% - 59% = Hybrid
60%+ = AI
`;

const modeInstructions = {
    full: "Perform a complete analysis of all four categories.",
    lexical: "Focus on vocabulary, word choice, repetition, and phrasing.",
    syntactic: "Focus on sentence structure, syntax, and sentence variation.",
    rhetorical: "Focus on rhetorical stance, tone, and argument presentation.",
    formatting: "Focus on formatting, paragraph structure, and presentation."
};

app.get("/api/health", (req, res) => {
    res.json({
        status: "Capricorn backend online",
        model: process.env.OPENROUTER_MODEL ||
            "openrouter/free"
    });
});

app.post("/api/chat", async (req, res) => {
    try {
        const { message, apiKey, mode } = req.body || {};

        if (typeof message !== "string" || !message.trim()) {
            return res.status(400).json({
                error: "Please enter text to analyze."
            });
        }

        if (message.length > 15000) {
            return res.status(400).json({
                error: "Maximum text length is 15,000 characters."
            });
        }

        // Use visitor key if supplied, otherwise use Render's key.
        const key =
            typeof apiKey === "string" && apiKey.trim()
                ? apiKey.trim()
                : process.env.OPENROUTER_API_KEY;

        // Always use the server-configured model; ignore stale browser selections.
        const selectedModel =
            process.env.OPENROUTER_MODEL || "openrouter/free";

        if (!key) {
            return res.status(500).json({
                error: "No API key found. Add one in API Settings or configure Render Environment."
            });
        }

        const selectedMode = modeInstructions[mode] ||
            modeInstructions.full;

        const response = await fetch(
            "https://openrouter.ai/api/v1/chat/completions",
            {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${key}`,
                    "Content-Type": "application/json",
                    "X-OpenRouter-Title": "Capricorn"
                },
                body: JSON.stringify({
                    model: selectedModel,
                    messages: [
                        {
                            role: "system",
                            content: SYSTEM_PROMPT + "\n\n" + selectedMode
                        },
                        {
                            role: "user",
                            content: message
                        }
                    ]
                })
            }
        );

        const rawResponse = await response.text();

        let data;

        try {
            data = JSON.parse(rawResponse);
        } catch {
            console.error("Invalid OpenRouter response:", rawResponse.slice(0, 500));

            return res.status(502).json({
                error: "The AI provider returned an invalid response."
            });
        }

        if (!response.ok) {
            console.error("OpenRouter error:", data);

            return res.status(502).json({
                error: data.error?.message ||
                    "OpenRouter could not process your request."
            });
        }

        const reply = data.choices?.[0]?.message?.content;

        if (typeof reply !== "string" || !reply.trim()) {
            return res.status(502).json({
                error: "The AI returned an empty response."
            });
        }

        return res.json({ reply });

    } catch (error) {
        console.error("Capricorn server error:", error);

        return res.status(500).json({
            error: "Capricorn could not connect to the AI service. Check your server logs."
        });
    }
});

app.use("/api", (req, res) => {
    res.status(404).json({
        error: "API route not found."
    });
});

app.listen(PORT, "0.0.0.0", () => {
    console.log(`Capricorn Studio running on port ${PORT}`);
});
