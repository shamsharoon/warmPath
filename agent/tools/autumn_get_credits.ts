import { defineTool } from "eve/tools";
import { z } from "zod";
import { autumn, fail } from "../lib/autumn";

export default defineTool({
  description: "Autumn credits remaining, used, and total. Free to call.",
  inputSchema: z.object({}),
  async execute() {
    const client = await autumn();
    const credits = await client.getCredits();
    if (credits.err) {
      fail(credits.val);
    }
    return credits.val;
  },
});
