const form = document.querySelector("#shorten-form");
const originalUrlInput = document.querySelector("#original-url");
const submitButton = form.querySelector('button[type="submit"]');
const result = document.querySelector("#result");
const shortUrlLink = document.querySelector("#short-url");
const copyButton = document.querySelector("#copy-url");
const statusMessage = document.querySelector("#status");

form.addEventListener("submit", async (event) => {
    event.preventDefault();
    result.hidden = true;
    submitButton.disabled = true;
    statusMessage.textContent = "Shortening URL…";

    try {
        const response = await fetch("/api/urls", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ originalUrl: originalUrlInput.value })
        });
        const data = await response.json();

        if (!response.ok) {
            statusMessage.textContent = data.error || "Could not shorten the URL.";
            return;
        }

        shortUrlLink.href = data.shortUrl;
        shortUrlLink.textContent = data.shortUrl;
        result.hidden = false;
        statusMessage.textContent = "Short URL ready.";
    } catch {
        statusMessage.textContent = "Could not shorten the URL. Please try again.";
    } finally {
        submitButton.disabled = false;
    }
});

copyButton.addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(shortUrlLink.textContent);
        statusMessage.textContent = "Link copied.";
    } catch {
        statusMessage.textContent = "Copy the short URL manually.";
    }
});
