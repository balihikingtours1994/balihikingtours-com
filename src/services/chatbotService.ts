export async function handleChatbotRequest(messages: any[], _origin?: string) {
  const response = await fetch("/api/chatbot", {
    method: "POST",
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
    },
    body: JSON.stringify({ messages }),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to process chatbot request");
  }
  return response.json();
}
