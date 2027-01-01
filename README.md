# Agent hive

A small local page that shows the helper agents Claude Code is running on your computer, as bees in a pixel art hive.

## Start it

1. Install [Node.js](https://nodejs.org), version 20 or newer.
2. Get the files:

   ```
   git clone https://github.com/gtu56/agent-hive.git
   ```

3. On Windows, double-click `Open the hive.cmd`. Anywhere else, run `node server.mjs` in the folder.
4. The page is at http://127.0.0.1:4190

To get a newer version later, run `git pull` in the folder.

## Good to know

- It only reads the logs Claude Code already writes in the `.claude` folder of your user. It sends nothing anywhere.
- Only the computer it runs on can open the page.
- It cannot show agents that run on another computer or in the cloud.
- No packages to install.
