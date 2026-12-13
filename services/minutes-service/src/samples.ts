/**
 * Transcripts returned by the simulated speech-recognition service (IASR) when no
 * transcription key is configured. They are clearly labelled as simulated in the app.
 * Each one is a realistic mixed Arabic and English lecture for a demo course.
 */
export const SAMPLE_TRANSCRIPTS: Record<string, string> = {
  CSE471: `Good morning everyone. Today we continue with distributed machine learning and we focus on federated learning.
Federated learning is a way to train one shared model across many devices without collecting the raw data in one place.
يعني البيانات بتفضل على الموبايل أو المستشفى، واللي بيتبعت للسيرفر هو تحديثات النموذج بس.
The central server sends the current global model to a group of clients at the start of every round.
Each client trains the model locally on its own data for a few epochs using stochastic gradient descent.
After local training, each client sends its model update back to the server, not its data.
The server combines the updates with federated averaging, which is a weighted average based on how many samples each client has.
Federated averaging was introduced by McMahan and colleagues at Google in 2017 for keyboard prediction on phones.
الميزة الأساسية للتعلم الموحد هي الخصوصية، لأن البيانات الشخصية ما بتخرجش من الجهاز.
But privacy is not guaranteed automatically, because model updates can still leak information about the training data.
That is why we combine federated learning with differential privacy, where we add calibrated noise to the updates.
Another protection is secure aggregation, where the server can only see the sum of the updates and never an individual update.
The biggest practical challenge is non-IID data, which means each client's data has a different distribution.
For example, one hospital may see mostly older patients while another sees mostly children.
مع البيانات غير المتجانسة، النموذج العام ممكن يتحرك في اتجاهات متعارضة ويبطأ التقارب.
Algorithms like FedProx add a proximal term to keep each local model close to the global model and reduce client drift.
Communication cost is the second challenge, because sending a full model every round is expensive on mobile networks.
We reduce communication with fewer rounds, more local epochs, and compression techniques such as quantization of the updates.
The third challenge is stragglers, which are slow or disconnected clients that delay a round.
In practice the server samples only a fraction of clients per round, for example ten percent, and ignores late responses.
Let me compare this with centralized training: centralized training usually reaches higher accuracy because the data is IID and in one place.
Federated learning trades some accuracy for privacy and for using data that could never be collected centrally.
Real applications include next-word prediction on keyboards, medical imaging across hospitals, and fraud detection across banks.
في المعمل الجاي هنستخدم مكتبة Flower عشان نعمل محاكاة لعشرة عملاء على بيانات MNIST.
For the lab, you should install Flower and PyTorch before Thursday and run the starter notebook.
Remember to read chapter 9 of the textbook on federated optimization before the next lecture.
The assignment on federated averaging is due next Sunday at midnight, and you must submit it on the course page.
On the exam you should be able to explain federated averaging, non-IID data, and why updates can still leak information.
To summarize, federated learning trains a shared model by moving computation to the data instead of moving data to the computation.
Next week we will discuss personalization, where each client keeps a slightly different version of the global model.`,

  CSE352: `Welcome back. Today's topic is congestion control in TCP, which is one of the most important ideas in computer networks.
Congestion happens when senders inject more traffic than the network links and router buffers can handle.
لما الراوتر الـ buffer بتاعه يتملي، بيبدأ يرمي packets، والـ sender بيعرف إن فيه congestion.
TCP keeps a congestion window that limits how many unacknowledged bytes a sender can have in flight.
The congestion window is different from the receiver window, which protects the receiver and not the network.
TCP starts with slow start, where the congestion window doubles every round-trip time until it reaches the slow start threshold.
Slow start is not actually slow, because the growth is exponential.
After the threshold, TCP switches to congestion avoidance and increases the window by one segment every round-trip time.
This behaviour is called additive increase, multiplicative decrease, or AIMD.
When three duplicate acknowledgements arrive, TCP Reno assumes a single packet was lost and uses fast retransmit.
With fast recovery, the window is cut in half instead of going back to one segment.
لو حصل timeout، ده مؤشر إن الـ congestion شديد، فالـ window بترجع لـ segment واحد وبنبدأ slow start من الأول.
TCP CUBIC is the default in Linux today, and it grows the window as a cubic function of the time since the last loss.
BBR from Google takes a different approach and estimates the bottleneck bandwidth and the round-trip time instead of reacting to loss.
Fairness means that flows sharing a bottleneck link should get roughly equal shares of the bandwidth.
AIMD converges to fairness because the multiplicative decrease shrinks large windows more than small ones.
Bufferbloat is a problem where very large router buffers cause high delay even though there is little packet loss.
Active queue management such as RED and CoDel drops packets early to keep queues short.
الفكرة إننا نرمي packets بدري شوية عشان نبلغ الـ senders قبل ما الـ queue تتملي خالص.
You should practice drawing the congestion window over time for slow start, congestion avoidance, fast recovery and timeout.
Homework 4 asks you to trace a TCP Reno connection and it is due on Wednesday.
Make sure you read sections 3.6 and 3.7 of Kurose and Ross before the quiz next week.
In the lab you will use Wireshark to measure the round-trip time and see the window grow.
To summarize, TCP uses the congestion window, slow start, congestion avoidance and AIMD to share the network fairly without overloading it.`,

  CSE331: `Today we talk about software requirements and how they become user stories in Scrum.
A business requirement explains why the organization wants the system, for example reducing energy use by ten percent.
A customer requirement describes what a type of user needs, written in the user's language.
A functional requirement describes a behaviour of the system, and it usually starts with the system shall.
الـ non-functional requirements بتوصف الجودة، زي الأداء والأمان وسهولة الاستخدام، مش وظيفة معينة.
Every requirement must be testable, which means we can write a test that passes or fails.
A vague requirement like the system should be fast is not testable, but load the dashboard within two seconds for ninety five percent of requests is testable.
Traceability links each functional requirement back to a customer requirement and forward to a user story and a test.
In Scrum, the product backlog is the ordered list of everything the product needs.
A user story follows the template as a role, I need something, so that I get some benefit.
Acceptance criteria use the given, when, then format so the team agrees on when a story is done.
القصة لازم تكون صغيرة كفاية إنها تخلص جوه sprint واحد.
Story points estimate relative effort, and we use the Fibonacci scale because uncertainty grows with size.
Planning poker reduces anchoring, because everyone shows their card at the same time.
Velocity is the number of story points a team finishes in a sprint, and we use it to forecast the schedule.
PERT estimation uses optimistic, most likely and pessimistic values, and the expected value is O plus four M plus P divided by six.
The definition of done is a shared checklist, for example code reviewed, tests passing and deployed to staging.
You should prepare your team's product backlog with at least fifteen stories before next week.
Remember to write acceptance criteria for every story, because stories without criteria will lose marks.
The deliverable for milestone two is due on Thursday and you must upload it as one PDF.
To summarize, good requirements are testable and traceable, and Scrum turns them into small estimated stories that the team delivers sprint by sprint.`,

  MTH201: `Today we study eigenvalues and eigenvectors, which are central to linear algebra and to many algorithms.
An eigenvector of a square matrix A is a non-zero vector v such that A times v equals lambda times v.
The scalar lambda is called the eigenvalue that belongs to that eigenvector.
يعني المصفوفة بتمد المتجه أو بتضغطه بس من غير ما تغير اتجاهه.
To find the eigenvalues we solve the characteristic equation, the determinant of A minus lambda I equals zero.
For a two by two matrix the characteristic polynomial has degree two, so there are at most two eigenvalues.
After we find each eigenvalue, we find its eigenvectors by solving A minus lambda I times v equals zero.
The set of all eigenvectors for one eigenvalue together with the zero vector is called the eigenspace.
A matrix is diagonalizable when it has enough linearly independent eigenvectors to form a basis.
If A is diagonalizable, we can write A equals P D P inverse, where D is the diagonal matrix of eigenvalues.
Diagonalization makes powers easy, because A to the power k equals P D to the k P inverse.
المصفوفات المتماثلة دايمًا ليها eigenvalues حقيقية وeigenvectors متعامدة.
The trace of a matrix equals the sum of its eigenvalues and the determinant equals their product.
Google's PageRank is an eigenvector problem, and principal component analysis uses the eigenvectors of the covariance matrix.
You should practice finding eigenvalues of three by three matrices, especially triangular ones where the eigenvalues are on the diagonal.
Homework 6 covers sections 5.1 to 5.3 and it is due on Monday.
Make sure you review determinants before the next lecture because we will use them all the time.
To summarize, eigenvalues come from the characteristic equation, eigenvectors from the null space of A minus lambda I, and diagonalization turns matrix powers into simple multiplication.`,
};

export function sampleTranscriptFor(courseCode: string): string {
  const key = courseCode.replace(/\s+/g, '').toUpperCase();
  return SAMPLE_TRANSCRIPTS[key] ?? SAMPLE_TRANSCRIPTS.CSE331!;
}
