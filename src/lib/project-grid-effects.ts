import { createDitherGlow, type DitherGlow } from "./dither-glow";

/**
 * Cursor glow for one grid, drawn (dithered, on the GPU) into `glowHost`, an element covering the
 * grid. It stands in for the hidden native cursor, so it sits exactly on the pointer; only its
 * strength is eased. Return cleanup for Astro's client-side page swaps.
 */
export function attachProjectGridEffects(
	grid: HTMLElement,
	glowHost: HTMLElement,
) {
	const controller = new AbortController();
	const { signal } = controller;
	const finePointer = matchMedia("(hover: hover) and (pointer: fine)");
	const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
	let frame = 0;
	let previousTime = 0;
	let inside = false;
	let x = 0;
	let y = 0;
	let opacity = 0;
	let targetOpacity = 0;
	let lastPointer: { x: number; y: number } | undefined;
	// created on first use, so touch devices (which never get the glow) don't spin up WebGL
	let glow: DitherGlow | undefined;

	const paint = () => {
		if (!glow && opacity === 0) return;
		glow ??= createDitherGlow(glowHost);
		glow.update(x, y, 179 * opacity, opacity);
	};

	const animate = (time: number) => {
		frame = 0;
		const elapsed = previousTime ? time - previousTime : 16;
		previousTime = time;
		const fade = reducedMotion.matches ? 1 : 1 - Math.exp(-elapsed / 85);
		opacity += (targetOpacity - opacity) * fade;
		const settled = Math.abs(targetOpacity - opacity) < 0.001;
		if (settled) opacity = targetOpacity;
		paint();
		if (!settled) frame = requestAnimationFrame(animate);
	};

	const schedule = () => {
		if (frame) return;
		previousTime = 0;
		frame = requestAnimationFrame(animate);
	};

	const leave = () => {
		inside = false;
		targetOpacity = 0;
		delete grid.dataset.pointerActive;
		schedule();
	};

	const updatePosition = (clientX: number, clientY: number) => {
		const rect = grid.getBoundingClientRect();
		if (
			!rect.width ||
			!rect.height ||
			clientX < rect.left ||
			clientX > rect.right ||
			clientY < rect.top ||
			clientY > rect.bottom
		) {
			leave();
			return;
		}
		x = clientX - rect.left;
		y = clientY - rect.top;
		// Full size at 5% inward, shrinking gradually to zero at 1% inward.
		const edgeDistance = Math.min(
			x / rect.width,
			1 - x / rect.width,
			y / rect.height,
			1 - y / rect.height,
		);
		const intensity = Math.max(0, Math.min(1, (edgeDistance - 0.01) / 0.04));
		targetOpacity = intensity * intensity * (3 - 2 * intensity);
		inside = true;
		grid.dataset.pointerActive = "";
		// Now, not in animate(): the shader's own frame loop runs before it, so a position set
		// there would show a frame late.
		paint();
		schedule();
	};
	const move = (event: PointerEvent) => {
		if (event.pointerType !== "mouse" || !finePointer.matches) return;
		lastPointer = { x: event.clientX, y: event.clientY };
		updatePosition(event.clientX, event.clientY);
	};
	const refreshPosition = () => {
		if (inside && lastPointer) updatePosition(lastPointer.x, lastPointer.y);
	};

	grid.addEventListener("pointerenter", move, { signal });
	grid.addEventListener("pointermove", move, { signal });
	grid.addEventListener("pointerleave", leave, { signal });
	grid.addEventListener("pointercancel", leave, { signal });
	// Scroll changes the grid's viewport position even when the pointer stays still.
	window.addEventListener("scroll", refreshPosition, { passive: true, signal });
	window.addEventListener("resize", refreshPosition, { signal });
	window.addEventListener("blur", leave, { signal });
	finePointer.addEventListener("change", leave, { signal });
	reducedMotion.addEventListener("change", leave, { signal });

	return () => {
		controller.abort();
		cancelAnimationFrame(frame);
		delete grid.dataset.pointerActive;
		glow?.dispose();
	};
}
