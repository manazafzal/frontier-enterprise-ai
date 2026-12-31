# Portfolio and CV alignment

The published CV remains the owner's approved three-page document. It intentionally
selects five of the six featured projects rather than acting as another catalogue.
This check cannot regenerate, replace, or publish the CV. Content changes require
ordinary review of factual claims, dates, and evidence before publication.

```sh
python -m pip install -r scripts/verify-portfolio-cv-requirements.txt
python scripts/verify-portfolio-cv.py --output publication-alignment.json
```

The live checker fetches only the public homepage, Lab, evidence index, CV page and
canonical PDF. It validates the six featured/eight supporting manifest, historical
case count, application routes, the canonical three-page CV, printed and clickable
contact links, project selection and project destinations across HTML/PDF.
It writes no personal CV content to the report, only test labels and the PDF digest.
It exits nonzero on mismatches or unavailable resources. Run it after publication
and before stating that the website and CV are aligned.

For offline verification, place the five response bodies in a local directory as
`homepage.html`, `lab.html`, `evidence.html`, `cv.html`, and
`cv-Manaz-Afzal-CV.pdf`. Pass `--snapshot-dir DIRECTORY`.

This is a structural publication check, not an independent validation of the
CV's work history, project metrics, accessibility, or a substitute for testing each
application. It does not automatically change the historical evidence or add
projects to the CV when the website changes.
