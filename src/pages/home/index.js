import "../../shared/navigation.js";
import { setupPlayback } from "../../features/portfolio/playback.js";
import { setupGallery } from "../../features/portfolio/gallery.js";
import { setupLightbox } from "../../features/portfolio/lightbox.js";

const { works } = JSON.parse(document.querySelector("#portfolio-data").textContent);
const dialog = document.querySelector("#lightbox");
let lightbox;
let gallery;
const playback = setupPlayback({
  isModalOpen: () => dialog.open,
  onMotionChange: () => {
    lightbox?.syncMotion();
    gallery?.syncMotion();
  },
});
const motion = {
  ...playback,
  sync() {
    playback.sync();
    gallery?.syncMotion();
  },
};
gallery = setupGallery(works, motion);
lightbox = setupLightbox(gallery.getWorks, motion);
